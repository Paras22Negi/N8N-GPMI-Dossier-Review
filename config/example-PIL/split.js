// ═══════════════════════════════════════════════════════════════════════
// BATCH SPLIT — PATIENT INFORMATION LEAFLET (PIL) — v4.2 (pairs with PIL System Message v3.2)
//
// v3 change: a section that itself holds more than MAX_PARAGRAPHS_PER_CHUNK
// distinct paragraphs (step 6b) is now sub-split into multiple parts, each
// its own call — production evidence showed a 109-paragraph Section 2 call
// return a complete paragraph checklist but only 1 real finding, because
// fully dual-verifying that many paragraphs in one response doesn't fit the
// AI Agent's output token budget; the model silently degraded instead of
// erroring. Every part still shares its parent section's document_sequence_no,
// so the merge step rolls them back into one summary_index row, and only
// the mandatory version-control cross-check is skipped on continuation
// parts (Part 2+) — repeating a whole-document check per part would only
// multiply the redundant-check problem the v2 change was already managing.
//
// v2 change: extracts the document's version_code/revision_date ONCE from
// wherever they are physically printed in DOC1 (typically Section 6), and
// injects them into EVERY chunk's [PIL AUDIT CONTEXT] header — so version
// control can be independently verified against AEMPS on every call, not
// only in the one chunk that happens to contain the line.
//
// Splits DOC1 (the PIL, Test Document) into one chunk per structural
// section — the bold/unnumbered Title block, then each numbered section
// (1, 2, 3, ... as they actually appear) — so the AI Agent reviews one
// section per call and cannot silently skip a section's content the way
// it could when reviewing the whole document in a single pass.
//
// Modeled on the Stability Protocol batch-split node's architecture
// (DOCUMENT N (ROLE) parsing, docRoles, _batch metadata, per-chunk task
// instructions) but the boundary-detection logic is PIL-specific: a PIL
// has no data tables to chunk around — its structure is a title block
// followed by N numbered sections, product-agnostic by design (detection
// keys off the "<number>. " heading pattern, never off product name or
// exact section wording, so this works unchanged for any product).
//
// Reference docs are appended to EVERY chunk in full — small enough
// (QQ Formula, SmPC, Storage Condition, etc.) that there's no token-budget
// reason to filter them per chunk, unlike the Stability doc's large data
// tables. This avoids ever dropping a reference document from a section
// that needs it.
//
// INPUT:  Single item with userMessage/chatInput/message containing all DOCs
// OUTPUT: N items — one per detected section chunk, or more if step 6b had
//         to sub-split an oversized section into multiple parts. BATCH_SIZE = 1
// ═══════════════════════════════════════════════════════════════════════

const BATCH_SIZE = 1;

// A section whose own body holds more than this many distinct paragraphs
// gets sub-split into multiple calls (see step 6b below) — production
// evidence: a 109-paragraph section returned a complete paragraph checklist
// but only 1 real finding, because fully dual-verifying that many paragraphs
// in one response doesn't fit the AI Agent's output token budget. 25 was
// chosen because the largest section observed to complete successfully in
// one call had 28 paragraphs, so this leaves headroom below that line.
const MAX_PARAGRAPHS_PER_CHUNK = 25;

const raw = ($input.first().json?.userMessage
  || $input.first().json?.chatInput
  || $input.first().json?.message
  || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');

if (!raw || raw.length < 100) {
  return [$input.first()];
}

// ── 1. Split into DOC sections (same convention as the Stability splitter) ──
const docSplitPattern = /={10,}\nDOCUMENT (\d+) \(([^)]+)\)\n/g;
const docStarts = [];
let dm;
while ((dm = docSplitPattern.exec(raw)) !== null) {
  docStarts.push({
    docNum: parseInt(dm[1]),
    role: dm[2].trim(),
    headerStart: dm.index,
    contentSearchFrom: dm.index + dm[0].length
  });
}

if (docStarts.length === 0) {
  return [$input.first()];
}

const docSections = [];
for (let i = 0; i < docStarts.length; i++) {
  const ds = docStarts[i];
  const nextStart = (i + 1 < docStarts.length)
    ? docStarts[i + 1].headerStart
    : raw.length;

  const afterFirstHeader = raw.indexOf('\n', ds.contentSearchFrom);
  const secondBar = raw.indexOf('='.repeat(10), afterFirstHeader);
  let contentStart;
  if (secondBar !== -1 && secondBar < nextStart) {
    contentStart = raw.indexOf('\n', secondBar) + 1;
  } else {
    contentStart = afterFirstHeader + 1;
  }

  docSections.push({
    docNum: ds.docNum,
    role: ds.role,
    header: raw.substring(ds.headerStart, contentStart),
    content: raw.substring(contentStart, nextStart).trimEnd(),
    full: raw.substring(ds.headerStart, nextStart)
  });
}

// ── 2. Find DOC1 (the PIL / Test Document) and reference docs ──────────
const doc1 = docSections.find(d => d.docNum === 1);
const otherDocs = docSections.filter(d => d.docNum !== 1);

if (!doc1) {
  return [$input.first()];
}

const docRoles = docSections.map(d => ({
  doc_id: d.docNum,
  role: d.role,
  filename: (() => {
    const m = d.header.match(/^File:\s*(.+)$/m);
    return m ? m[1].trim() : '';
  })(),
  paragraphs: (d.content.match(/\n/g) || []).length
}));

const preamble = raw.substring(0, docStarts[0].headerStart);
const otherDocsText = otherDocs.map(d => d.full).join('\n');

const doc1Filename = docRoles.find(r => r.doc_id === 1)?.filename || '';
const doc1NumberMatch = doc1Filename.match(/^(\d+)/);
const doc1Number = doc1NumberMatch ? doc1NumberMatch[1] : '';

// ── 2a. NEW (v2): Extract document version_code/revision_date ONCE from
// wherever they are physically printed in DOC1 (typically Section 6),
// so this can be injected into EVERY chunk's context header below —
// enabling independent AEMPS/reference/trained-data verification of the
// version line on every call, not just the one chunk containing it. ──
function stripPrefixForVersionScan(line) {
  return line
    .replace(/^\[\d+\]\s*/, '')
    .replace(/^(?:TABLE_ROW|TABLE_HEADER|PARAGRAPH|HEADING\d*):\s*/i, '')
    .trim();
}
const doc1PlainLines = doc1.content.split('\n').map(stripPrefixForVersionScan);
const doc1PlainText = doc1PlainLines.join('\n');

const versionLineMatch = doc1PlainText.match(/version\s*:?\s*([A-Za-z0-9][A-Za-z0-9\-\.\/ %]+)/i);
const revisionDateMatch = doc1PlainText.match(/date of (?:last )?revision[^:]*:\s*([A-Za-z0-9 ]+)/i);

// ── 2b. (v3.9) Source link declared at the END of the PIL ─────────────────────────────────────────
// A leaflet is often made from a public leaflet whose web address is printed at its end (e.g. an EMC page). It is extracted ONCE from
// the last paragraphs of DOC1 and handed to EVERY chunk in its own block, kept apart from the leaflet text: the bare address line is
// removed from the text to audit, so the AI uses it only as the source reference, never as leaflet content. CIMA addresses and the
// company's own sites are not "declared sources".
const _tailUrls = [];
for (const _ln of doc1PlainLines.slice(-30)) {
  for (const _u of (_ln.match(/https?:\/\/[^\s"'<>)\]]+/gi) || [])) {
    const _clean = _u.replace(/[.,;:]+$/, '');
    if (!_tailUrls.includes(_clean)) _tailUrls.push(_clean);
  }
}
const declaredSourceLinks = _tailUrls.filter((u) => !/cima\.aemps\.es|ExamplePharma|example-org/i.test(u)).slice(0, 3);
const _isDeclaredLinkLine = (line) => {
  const t = stripPrefixForVersionScan(line).replace(/[.,;:]+$/, '');
  return declaredSourceLinks.some((u) => t === u);
};
const sourceReferenceBlock =
  '\n=== SOURCE REFERENCE FOR THIS REVIEW (supplied by the pipeline from the END of DOC1; it is NOT text of the leaflet and is NOT to be audited) ===\n'
  + (declaredSourceLinks.length
    ? 'Declared source link: ' + declaredSourceLinks.join(' ; ') + '\n(Prompt rule 0 applies: this address is the ONLY external public source for this PIL.)\n'
    : 'Declared source link: NONE (no non-CIMA web address at the end of the PIL; CIMA stays the primary public source).\n')
  + '=== END SOURCE REFERENCE ===\n\n';

const documentVersionControl = {
  version_code: versionLineMatch ? versionLineMatch[1].trim() : null,
  revision_date: revisionDateMatch ? revisionDateMatch[1].trim() : null
};

// ── 3. Utility: strip extraction prefix tags from a line ───────────────
function stripPrefix(line) {
  return line
    .replace(/^\[\d+\]\s*/, '')
    .replace(/^(?:TABLE_ROW|TABLE_HEADER|PARAGRAPH|HEADING\d*):\s*/i, '')
    .trim();
}

// Whether the RAW (unstripped) line was explicitly tagged as a heading by
// the upstream extraction step (preferred signal — more reliable than
// guessing from a bare number at the start of a paragraph).
function isTaggedHeadingLine(rawLine) {
  return /^(?:\[\d+\]\s*)?HEADING\d*:/i.test(rawLine);
}

// ── 4. Section boundary detection — generic numbered-heading pattern ───
// Matches "1. What is..." / "2. What you need to know..." etc. — the
// number + period + heading text pattern is standard PIL structure
// (EU/RTCA QRD template convention) regardless of product name or the
// exact wording of each heading, so this is product-agnostic by design.
// Section numbering length allows up to 2 digits in case a PIL has an
// irregular/extended section list.
const NUMBERED_HEADING_RE = /^(\d{1,2})\.\s+\S/;

// Shared paragraph-unit detector — the real production extraction format
// tags EVERY paragraph on its own single line ("[N] PARAGRAPH: text",
// "[N] TABLE_ROW: text", etc.) with no blank line between them. Used both
// by enumerateParagraphs() (step 7a, to build the per-chunk checklist) and
// by findParagraphLineBoundaries() (step 6b, to decide where a section can
// be safely cut into sub-chunks) — one definition so the two never disagree
// about what counts as "one paragraph."
const TAGGED_LINE_RE = /^\[\d+\]\s*(?:PARAGRAPH|TABLE_ROW|TABLE_HEADER|HEADING\d*):/i;

const doc1RawLines = doc1.content.split('\n');
const headingHits = [];

// ── 4a. NEW — numbered-LIST detection (v4 fix, replaces/augments the verb
// blocklist below). Production evidence (execution 99011, Azithromycin PIL):
// "4. After reconstitution, there will be a usable volume of 15 ml, 30 ml."
// and "6. Rinse the oral syringe." both slipped past the verb blocklist (their
// first words, "After" and "Rinse", were never on it) and were mistaken for
// the real Section 4 and Section 6 headings. Because the dedup step below
// keeps only the FIRST occurrence of each printed number, this silently
// discarded the genuine "4. Possible adverse effects" and "6. Additional
// information" headings that actually appear later — Section 4's real content
// ended up bundled into a chunk labeled "Section 6", and Section 6's real
// content (the excipient/composition list — exactly what the known-effect
// excipient-warning cross-check needs) ended up bundled into "Section 5"
// instead, where nothing tells the model to expect excipient content at all.
// A verb blocklist is inherently whack-a-mole — the next unblocked verb
// reproduces this bug. The robust, generalizable signal instead: a genuine
// numbered INSTRUCTION or INGREDIENT list has 3+ consecutive integers packed
// within a few lines of each other (one item per line, in this tagged
// extraction format); a real PIL section heading never sits inside a run
// like that — the two adjacent real section numbers seen in this exact
// document (Section 5 at one line, Section 6 six lines later) are an
// isolated PAIR, not a run of three or more, so this correctly leaves them
// alone while excluding both list-item false positives.
const allNumberedLineHits = [];
for (let i = 0; i < doc1RawLines.length; i++) {
  const s = stripPrefix(doc1RawLines[i]);
  if (!s) continue;
  const m = s.match(NUMBERED_HEADING_RE);
  if (m) allNumberedLineHits.push({ lineIdx: i, num: parseInt(m[1], 10) });
}
const MAX_LIST_ITEM_LINE_GAP = 3; // consecutive list items are ~1 line apart in this tagged format
function isPartOfNumberedRun(hits, idx) {
  let chainLen = 1;
  let cursor = idx;
  while (cursor > 0) {
    const prev = hits[cursor - 1];
    const curr = hits[cursor];
    if (curr.num - prev.num === 1 && curr.lineIdx - prev.lineIdx <= MAX_LIST_ITEM_LINE_GAP) {
      chainLen++;
      cursor--;
    } else break;
  }
  cursor = idx;
  while (cursor < hits.length - 1) {
    const next = hits[cursor + 1];
    const curr = hits[cursor];
    if (next.num - curr.num === 1 && next.lineIdx - curr.lineIdx <= MAX_LIST_ITEM_LINE_GAP) {
      chainLen++;
      cursor++;
    } else break;
  }
  return chainLen >= 3;
}
const numberedRunLineIdx = new Set();
for (let idx = 0; idx < allNumberedLineHits.length; idx++) {
  if (isPartOfNumberedRun(allNumberedLineHits, idx)) {
    numberedRunLineIdx.add(allNumberedLineHits[idx].lineIdx);
  }
}

for (let i = 0; i < doc1RawLines.length; i++) {
  const rawLine = doc1RawLines[i];
  const stripped = stripPrefix(rawLine);
  if (!stripped) continue;

  const numMatch = stripped.match(NUMBERED_HEADING_RE);
  if (!numMatch) continue;

  // Prefer an explicit HEADING tag from extraction when present. If the
  // extractor doesn't tag headings distinctly, fall back to heuristics that
  // rule out table rows / long body text that merely happens to start with
  // a number followed by a period (e.g. a dosage instruction like
  // "1. Wash your hands." inside a numbered list is NOT a section heading).
 const explicitlyTagged = isTaggedHeadingLine(rawLine);
  const looksLikeHeading = stripped.length <= 160
    && !/[|=]{2,}/.test(stripped)
    && !numberedRunLineIdx.has(i)
    && !/^\d{1,2}\.\s+(wash|take|hold|tilt|bring|gently|close|remove|apply|instill|do not touch)/i.test(stripped)
    // Reject numbered lines that are actually IMAGE_ANALYSIS sub-item labels —
    // e.g. "6. **ANOMALIES:** None observed..." from inside an [IMAGE_ANALYSIS(N): "..."]
    // block, which matches NUMBERED_HEADING_RE and is short enough to pass the length
    // check above, but is never a real PIL section heading.
    && !/^\d{1,2}\.\s+\*{0,2}(image\s*type|description|anomalies|chromatogram|table|graph\/?plot|molecular\s*structure)\b/i.test(stripped);
  if (explicitlyTagged || looksLikeHeading) {
    headingHits.push({
      lineIdx: i,
      sectionNoPrinted: numMatch[1],
      headingText: stripped
    });
  }
}

// Deduplicate — keep the first hit per printed section number in the order
// encountered; a real PIL heading for "1." should only appear once, but if
// extraction noise produces a false repeat, don't split on it twice.
const seenSectionNos = new Set();
const dedupedHeadings = [];
for (const h of headingHits) {
  if (seenSectionNos.has(h.sectionNoPrinted)) continue;
  seenSectionNos.add(h.sectionNoPrinted);
  dedupedHeadings.push(h);
}

// ── 4b. Section-count invariant check — a real PIL ALWAYS has exactly 6
// numbered sections (confirmed across every real product in this dossier
// set: Tobramycin, Simvastatin, Aciclovir, Levetiracetam, Metronidazole —
// all exactly 6, with Section 4 and Section 6 headings word-for-word
// identical across every product, "Possible adverse effects" and "Contents
// of the package and additional information" respectively). If the
// detector finds a different count, that is itself worth surfacing to the
// AI Agent as a structural anomaly — either a genuinely non-standard PIL
// (worth a document_control finding) or a detector miss (a false-positive/
// false-negative heading) — never silently absorbed either way.
const sectionCountAnomalyNote = dedupedHeadings.length !== 6
  ? `[SECTION COUNT ANOMALY: detected ${dedupedHeadings.length} numbered section heading(s) ` +
    `(section numbers found: ${dedupedHeadings.map((h) => h.sectionNoPrinted).join(', ') || 'none'}), ` +
    `but a standard PIL always has EXACTLY 6 (no more, no less). Produce one formatting_checks ` +
    `finding (id DOC-SECTION-COUNT) noting this anomaly explicitly — do not silently treat whatever count was detected as ` +
    `normal. This may mean either (a) this Test Document genuinely has a non-standard section count ` +
    `(itself worth flagging), or (b) a real Section heading in the document was missed or an ` +
    `extraction/table-of-contents artifact was mistaken for one — mention both possibilities in ` +
    `\`reason\` since you cannot tell which from this chunk's own text alone.]`
  : '';

// ── 5. Fallback: no numbered headings detected at all ───────────────────
if (dedupedHeadings.length === 0) {
  const fallback = {
    json: {
      userMessage: preamble
        + `\n[PIL AUDIT CONTEXT]\n`
        + `[Chunk 1 of 1 — FULL DOCUMENT (no numbered section headings detected)]\n`
        + `[DOCUMENT CONTROL METADATA (deterministic extraction): version_code="${documentVersionControl.version_code || 'NOT FOUND'}", revision_date="${documentVersionControl.revision_date || 'NOT FOUND'}"]\n`
        + (sectionCountAnomalyNote ? sectionCountAnomalyNote + '\n' : '')
        + `[TASK: Audit the complete Patient Information Leaflet in one call (no section headings detected). `
        + `Apply system message §2–§15 in full. This call owns EVERY owner duty: document-wide checks, `
        + `reverse coverage for all sections, dose arithmetic, excipient trigger matrix, borrowed warnings, `
        + `version/revision/provenance. Number paragraphs by DOC1's own [N] tags. Allowed statuses: `
        + `COMPLIANT, NON_COMPLIANT, COMPLIANT_ASSUMED, INCONCLUSIVE, SKIPPED.]\n\n`
        + doc1.header
        + doc1.content
        + '\n'
        + otherDocsText,
      docRoles,
      _batch: {
        chunkIndex: 1,
        totalChunks: 1,
        chunkType: 'FULL_DOCUMENT',
        label: 'Full Document',
        sectionNo: null,
        sectionTitle: null,
        documentSequenceNo: null,
        allChunkLabels: ['Full Document'],
        documentVersionControl,
        docType: 'PIL',
        doc1Number,
        docRoles
      }
    }
  };
  return [fallback];
}

// ── 6. Build chunks: Title block + one chunk per detected numbered section ──
const chunks = [];

// Title chunk = everything before the first numbered heading. This is where
// the bold, unnumbered product-name line lives (if present) — it gets its
// own chunk and document_sequence_no: 0, matching the AI Agent prompt's
// Title/header handling rule, instead of being silently absorbed into
// whatever chunk came first.
const titleContent = doc1RawLines.slice(0, dedupedHeadings[0].lineIdx).join('\n').trimEnd();
chunks.push({
  chunkType: 'TITLE',
  sectionNoPrinted: 'Title',
  sectionTitle: titleContent
    .split('\n')
    .map(stripPrefix)
    .find(l => l.length > 0) || '(Title line not detected — review chunk content directly)',
  documentSequenceNo: 0,
  content: titleContent
});

for (let i = 0; i < dedupedHeadings.length; i++) {
  const hit = dedupedHeadings[i];
  const nextHit = dedupedHeadings[i + 1];
  const startLine = hit.lineIdx;
  const endLine = nextHit ? nextHit.lineIdx : doc1RawLines.length;
  const content = doc1RawLines.slice(startLine, endLine).join('\n').trimEnd();

  chunks.push({
    chunkType: 'SECTION',
    sectionNoPrinted: hit.sectionNoPrinted,
    sectionTitle: hit.headingText,
    documentSequenceNo: i + 1, // sequential position, independent of the printed number —
                               // robust to duplicated/reordered/irregular section numbering
    content
  });
}

// Full table_of_contents preview, built once from the pre-split chunk list
// (one entry per REAL heading), included in every call so the AI Agent (and
// any downstream merge step) always has the complete picture of what the
// final table_of_contents must look like. Computed here, before step 6b
// sub-splits any oversized section, so a section split into N parts still
// contributes exactly one preview entry — not N near-identical duplicates.
const tableOfContentsPreview = chunks.map(c => ({
  section_no: c.sectionNoPrinted,
  section_title: c.sectionTitle,
  appears_in_document_order: c.documentSequenceNo
}));

// ── 6b. Sub-split any section whose own body holds more paragraphs than
// MAX_PARAGRAPHS_PER_CHUNK — see that constant's comment for why. Every
// part keeps the parent section's own documentSequenceNo unchanged, so the
// merge step still rolls every part up into exactly one summary_index row;
// only paragraph_order (per finding, assigned by the AI Agent per part)
// distinguishes their position within that one section. ──
function findParagraphLineBoundaries(bodyLines) {
  const nonEmptyIdx = [];
  bodyLines.forEach((l, i) => { if (l.trim().length > 0) nonEmptyIdx.push(i); });
  const taggedCount = nonEmptyIdx.filter(i => TAGGED_LINE_RE.test(bodyLines[i])).length;
  const isTaggedFormat = nonEmptyIdx.length > 0 && taggedCount / nonEmptyIdx.length >= 0.5;
  if (isTaggedFormat) return nonEmptyIdx.filter(i => TAGGED_LINE_RE.test(bodyLines[i]));
  // Fallback: blank-line-separated prose — a paragraph starts at index 0 or
  // right after a blank line.
  const boundaries = [];
  for (let i = 0; i < bodyLines.length; i++) {
    if (bodyLines[i].trim().length === 0) continue;
    if (i === 0 || bodyLines[i - 1].trim().length === 0) boundaries.push(i);
  }
  return boundaries;
}

function splitOversizedSection(chunk, maxParas) {
  const lines = chunk.content.split('\n');
  const heading = lines[0];
  const bodyLines = lines.slice(1);
  const boundaries = findParagraphLineBoundaries(bodyLines);
  if (boundaries.length <= maxParas) return [chunk];

  const groups = [];
  for (let i = 0; i < boundaries.length; i += maxParas) groups.push(boundaries.slice(i, i + maxParas));

  return groups.map((group, gi) => {
    const partStart = group[0];
    const partEnd = gi === groups.length - 1 ? bodyLines.length : groups[gi + 1][0];
    const partBody = bodyLines.slice(partStart, partEnd);
    return {
      ...chunk,
      // Part 1 keeps chunkType 'SECTION' — its content still starts with the
      // real heading line, exactly like an unsplit section. Later parts are
      // 'SECTION_PART' so enumerateParagraphs() (which strips a leading
      // heading line only for chunkType 'SECTION') doesn't strip a phantom
      // heading that isn't actually there, silently dropping their first paragraph.
      chunkType: gi === 0 ? 'SECTION' : 'SECTION_PART',
      content: gi === 0 ? [heading, ...partBody].join('\n') : partBody.join('\n'),
      partIndex: gi + 1,
      partCount: groups.length,
      // Global paragraph number this part's own Para 1 actually is, within
      // the whole (pre-split) section — every group before this one has
      // exactly maxParas paragraphs by construction, so this is exact, not
      // an estimate. Without this, every part's checklist restarts at "Para
      // 1", and the AI naturally sets paragraph_order back to 1 too — the
      // merge step then sorts every part's paragraph 1 before every part's
      // paragraph 2, scrambling the section's real reading order. See
      // formatParagraphChecklist()'s `startNo` param below.
      startParaNo: gi * maxParas + 1,
      fullSectionContent: chunk.content
    };
  });
}

const expandedChunks = chunks.flatMap(c => c.chunkType === 'SECTION' ? splitOversizedSection(c, MAX_PARAGRAPHS_PER_CHUNK) : [c]);

const totalChunks = expandedChunks.length;
const allChunkLabels = expandedChunks.map(c => {
  const base = c.chunkType === 'TITLE' ? 'Title' : `Section ${c.sectionNoPrinted} — ${c.sectionTitle}`;
  return c.partCount ? `${base} (Part ${c.partIndex} of ${c.partCount})` : base;
});

// ── 7a. DETERMINISTIC PARAGRAPH ENUMERATION — this is the fix for content
// that keeps getting silently skipped even with per-section chunking and
// explicit "build a paragraph inventory yourself" instructions: relying on
// the model to notice every blank-line-separated paragraph on its own has
// repeatedly failed in practice (e.g. a Section 1 with a plain indication
// paragraph plus separate antibiotic-class and disposal-instruction
// paragraphs — the model checks the first, obvious one and stops).
// Instead, the splitter now does the paragraph counting itself — a purely
// mechanical, reliable operation — and hands the model a literal, quoted
// checklist it cannot "not notice," rather than an instruction to go build
// one. This applies to SECTION chunks (the Title chunk is usually one line
// and doesn't need it, but gets it too if it turns out to be multi-line). ──
function enumerateParagraphs(content, chunkType) {
  // Strip the leading heading line itself for SECTION chunks — the heading
  // is already covered by Data Point tracking; we only need the BODY
  // paragraphs enumerated here.
  const lines = content.split('\n');
  const bodyLines = chunkType === 'SECTION' ? lines.slice(1) : lines;

  // FIX: the real production extraction format tags EVERY paragraph on its
  // own single line — "[N] PARAGRAPH: text", "[N] TABLE_ROW: text", etc. —
  // with NO blank line between them. The original blank-line-split logic
  // was calibrated against a pandoc re-conversion that inserts blank lines,
  // which does not match this format: it saw one unbroken block of tagged
  // lines and returned "1 paragraph" containing everything concatenated,
  // literal [N] TAG: markers and all. Detect the tagged-line format first —
  // if a majority of non-empty lines start with a "[N] TAG:" prefix, treat
  // EACH tagged line as its own paragraph unit. Only fall back to blank-line
  // splitting for genuinely untagged prose (e.g. a re-parsed plain-text dump).
  // TAGGED_LINE_RE is defined once, shared with findParagraphLineBoundaries() below.
  const nonEmptyLines = bodyLines.filter(l => l.trim().length > 0);
  const taggedCount = nonEmptyLines.filter(l => TAGGED_LINE_RE.test(l)).length;
  const isTaggedFormat = nonEmptyLines.length > 0 && taggedCount / nonEmptyLines.length >= 0.5;

  let rawParas;
  if (isTaggedFormat) {
    // One paragraph per tagged line — this is the actual production format.
    rawParas = nonEmptyLines
      .filter(l => TAGGED_LINE_RE.test(l))
      .map(l => stripPrefix(l).trim())
      .filter(p => p.length > 0);
  } else {
    // Fallback: blank-line-separated prose (e.g. a plain-text re-extraction
    // with no per-line tags).
    const bodyText = bodyLines.join('\n');
    rawParas = bodyText.split(/\n\s*\n+/)
      .map(p => stripPrefix(p.replace(/\n/g, ' ')).trim())
      .filter(p => p.length > 0);
  }

  return rawParas;
}

// ═══════════════════════════════════════════════════════════════════════
// v4 (aligned to PIL System Message v3.0) — replaces the legacy v1/v2
// task scaffolding. Removed: "trained data" verification, legacy statuses
// ("Reference Not Available", "Not Applicable", "Partial Match",
// "Observation"), "document_control_checks" category, Data Point / Coverage
// Map / Unified Source Chart references (sections that no longer exist in
// the system message), and the per-section mandatory version-control check
// (it produced one duplicate DC finding per section — 8 in execution 112183).
// Added: global [N] paragraph numbering, owner responsibilities, whole-PIL
// presence scan, deterministic excipient pre-screen, full-section index on
// the last part of a split section (for reverse-coverage omission checks).
// ═══════════════════════════════════════════════════════════════════════

function enumerateParagraphsDetailed(content) {
  const nonEmpty = String(content || '').split('\n').filter(l => l.trim().length > 0);
  const tagged = nonEmpty.filter(l => TAGGED_LINE_RE.test(l));
  if (tagged.length > 0 && tagged.length / nonEmpty.length >= 0.5) {
    return tagged
      .map(l => {
        const m = l.match(/^\[(\d+)\]/);
        return { n: m ? parseInt(m[1], 10) : null, text: stripPrefix(l) };
      })
      .filter(p => p.text.length > 0);
  }
  return String(content || '')
    .split(/\n\s*\n+/)
    .map(p => stripPrefix(p.replace(/\n/g, ' ')).trim())
    .filter(p => p.length > 0)
    .map(t => ({ n: null, text: t }));
}

function pad3(n) { return n == null ? 'L' : String(n).padStart(3, '0'); }

function formatParagraphChecklist(paras) {
  if (!paras || paras.length === 0) return null;
  const lines = [
    ` DETERMINISTIC PARAGRAPH CHECKLIST (built by the splitter; numbers are DOC1's own global [N] tags):`,
    ` This chunk contains ${paras.length} DOC1 item(s). Produce at least one finding per item and exactly one`,
    ` paragraph_coverage_ledger row per item. Use the number shown as para_no and paragraph_order, and in the`,
    ` finding id as S<section>-P<NNN>-<TOPIC> (NNN = 3-digit zero-padded number, e.g. ¶93 -> P093).`,
    ` Full paragraph text is in [CHUNK CONTENT] below; the checklist truncates at 300 characters.`,
    ``
  ];
  paras.forEach((p, i) => {
    const num = p.n != null ? p.n : `L${i + 1}`;
    const t = p.text.length > 300 ? p.text.slice(0, 300) + '…' : p.text;
    lines.push(` ¶${num} (${p.text.length} chars): "${t}"`);
  });
  return lines.join('\n');
}

// ── Trigger dictionary: ingredient/warning keyword → embedded-table rows ──
const TRIGGER_DICT = [
  { label: 'Azo dye — Layer 1 Row 18 + Layer 2 "Azo colouring agents" (Layer 0a also if tartrazine)', re: /tartrazine|\bE\s?-?102\b|sunset\s*yellow|\bE\s?-?110\b|azorubine|carmoisine|\bE\s?-?122\b|amaranth|\bE\s?-?123\b|ponceau|cochineal\s*red|\bE\s?-?124\b|allura|\bE\s?-?129\b|brilliant\s*black|black\s*PN|\bE\s?-?151\b|brown\s*HT|\bE\s?-?155\b/i },
  { label: 'Sodium — Layer 1 Row 39 + Layer 2 Sodium thresholds (incl. sodium-salt dyes/lakes, quantify mg Na per dose unit)', re: /sodium|\bNaCl\b|croscarmellose|starch\s*glycolate|sunset\s*yellow|tartrazine|allura|ponceau|azorubine/i },
  { label: 'Lactose — Layer 1 Row 29 + Layer 2 Lactose', re: /lactose/i },
  { label: 'Sucrose — Layer 1 Row 37 + Layer 2 Sucrose', re: /sucrose|saccharose/i },
  { label: 'Glucose — Layer 1 Row 25 + Layer 2 Glucose', re: /glucose|dextrose/i },
  { label: 'Fructose — Layer 1 Row 22 + Layer 2 Fructose', re: /fructose/i },
  { label: 'Galactose — Layer 1 Row 23 + Layer 2 Galactose', re: /galactose/i },
  { label: 'Invert sugar — Layer 1 Row 14 + Layer 2 Invert sugar', re: /invert(ed)?\s*sugar/i },
  { label: 'Sorbitol — Layer 1 Row 40 + Layer 2 Sorbitol', re: /sorbitol|\bE\s?-?420\b/i },
  { label: 'Mannitol — Layer 1 Row 33 + Layer 2 Mannitol', re: /mannitol|\bE\s?-?421\b/i },
  { label: 'Maltitol/Isomalt — Layer 1 Row 32 + Layer 2 Maltitol', re: /maltitol|isomalt/i },
  { label: 'Xylitol — Layer 1 Row 42 + Layer 2 Xylitol', re: /xylitol/i },
  { label: 'Lactitol — Layer 1 Row 28 + Layer 2 Lactitol', re: /lactitol/i },
  { label: 'Aspartame/Phenylalanine — Layer 0a + Layer 1 Rows 13/20 + Layer 2', re: /aspartame|\bE\s?-?951\b|phenylalanine/i },
  { label: 'Propylene glycol — Layer 1 Row 36 (<quantity> placeholder) + Layer 2 thresholds', re: /propylene\s*glycol|\bE\s?-?1520\b/i },
  { label: 'Ethanol — Layer 1 Row 19 + Layer 2 Ethanol', re: /\bethanol\b|ethyl\s*alcohol|alcohol\s*\(?96/i },
  { label: 'Benzyl alcohol — Layer 0a + Layer 1 Row 8 + Layer 2', re: /benzyl\s*alcohol/i },
  { label: 'Parahydroxybenzoates — Layer 1 Row 34 + Layer 2', re: /paraben|hydroxybenzoate|\bE\s?-?21[4-9]\b/i },
  { label: 'Benzoic acid/benzoates — Layer 1 Row 6 + Layer 2', re: /benzoic|benzoate|\bE\s?-?21[0-2]\b/i },
  { label: 'Sorbic acid/sorbates — Layer 1 Row 7 + Layer 2', re: /sorbic|sorbate|\bE\s?-?20[0-3]\b/i },
  { label: 'Potassium — Layer 1 Row 35 + Layer 2 Potassium', re: /potassium/i },
  { label: 'Sulphites — Layer 1 Row 41 + Layer 2 Sulphites', re: /sulph?ite|metabisulph?ite|\bE\s?-?22[0-8]\b/i },
  { label: 'Soya — Layer 1 Row 2 + Layer 2 Soya oil (check lecithin/coating origin)', re: /\bsoy|soya|soybean|lecithin/i },
  { label: 'Peanut/arachis — Layer 1 Row 2 + Layer 2 Arachis oil', re: /peanut|arachis/i },
  { label: 'Sesame — Layer 1 Row 5 + Layer 2 Sesame oil', re: /sesame/i },
  { label: 'Gluten source — Layer 0a + Layer 1 Rows 11/26 + Layer 2 Wheat starch (maize starch is NOT gluten)', re: /gluten|wheat|\boats?\b|barley|\brye\b|triticale/i },
  { label: 'Castor oil polyoxyl — Layer 1 Row 3 + Layer 2', re: /castor|macrogolglycerol|cremophor|polyoxyl/i },
  { label: 'Polysorbates — Layer 2 Polysorbates', re: /polysorbate|\btween\b|\bE\s?-?43[2-6]\b/i },
  { label: 'Cyclodextrins — Layer 2 Cyclodextrins', re: /cyclodextrin|betadex|alfadex/i },
  { label: 'Benzalkonium chloride — Layer 1 Row 15 + Layer 2', re: /benzalkonium/i },
  { label: 'Cetostearyl/cetyl/stearyl alcohol — Layer 1 Rows 9/10 + Layer 2', re: /cetostearyl|cetearyl|cetyl\s*alcohol|stearyl\s*alcohol/i },
  { label: 'Lanolin — Layer 1 Row 30 + Layer 2 Wool fat', re: /lanolin|wool\s*fat/i },
  { label: 'BHA/BHT — Layer 1 Rows 16/17 + Layer 2', re: /butylated\s*hydroxy|butylhydroxy|\bBH[AT]\b|\bE\s?-?32[01]\b/i },
  { label: 'Boric acid/borates — Layer 2 Boric acid', re: /boric|borate/i },
  { label: 'Glycerol — Layer 1 Row 24 + Layer 2 Glycerol', re: /glycerol|glycerin|\bE\s?-?422\b/i },
  { label: 'Heparin — Layer 1 Row 27 + Layer 2', re: /heparin/i },
  { label: 'Latex — Layer 1 Row 31 + Layer 2', re: /latex/i },
  { label: 'Formaldehyde — Layer 1 Row 21 + Layer 2', re: /formaldehyde/i },
  { label: 'Organic mercury — Layer 1 Row 38 + Layer 2', re: /thiomersal|thimerosal|phenylmercur/i },
  { label: 'Aprotinin — Layer 1 Row 12 + Layer 2', re: /aprotinin/i },
  { label: 'Bergamot oil — Layer 1 Row 1 + Layer 2', re: /bergamot|bergapten/i },
  { label: 'Sodium laurilsulfate — Layer 2 (cutaneous)', re: /lauryl\s*sulph?ate|laurilsulph?ate/i },
  { label: 'Dextrans — Layer 2', re: /dextran/i },
  { label: 'Phosphate buffers — Layer 2 (ocular only)', re: /phosphate/i },
  { label: 'Titanium dioxide — no embedded row (record "no row"; flag only if a market rule is supplied)', re: /titanium\s*dioxide|\bE\s?-?171\b/i }
];

const WARNING_TERMS = [
  { label: 'allergic-reaction statements', re: /allergic\s*reaction/i },
  { label: 'asthma / acetylsalicylic acid (azo legend context)', re: /asthma|acetylsalicylic|aspirin/i },
  { label: 'colourant / azo wording', re: /colou?rant|colou?ring|\bazo\b/i },
  { label: 'sodium statements', re: /sodium/i },
  { label: 'phenylketonuria', re: /phenylketonuria/i },
  { label: 'coeliac/celiac', re: /coeliac|celiac/i },
  { label: 'hereditary sugar intolerance', re: /hereditary|lapp\s*lactase|malabsorption/i },
  { label: 'container words: bottle', re: /\bbottle/i },
  { label: 'container words: blister', re: /blister/i },
  { label: 'tablet colour words', re: /\b(white|yellow|blue|orange|pink|red|green|brown)\b/i },
  { label: 'score / divide / half tablet', re: /score|divid|\bhalf\b/i },
  { label: 'version / revision line', re: /version\s*:|date of (last )?revision/i },
  { label: 'adverse-reaction reporting statement', re: /reporting of side effects|report(ing)? (any )?side effects|farmacovigilancia|pharmacovigilance/i },
  { label: 'opening statements (read/keep this leaflet)', re: /read all of this leaflet|keep this leaflet|lea todo el prospecto|conserve este prospecto/i },
  { label: 'prescription legend', re: /prescription|receta|\bRx\b/i },
  { label: 'shelf life / expiry', re: /shelf\s*life|vida\s*útil|\d+\s*months|expiry|\bEXP\b/i },
  { label: 'disposal statement', re: /dispos|throw away|household waste|wastewater|desech|eliminaci[oó]n/i },
  { label: 'storage statement', re: /\bstore\b|below\s*\d+\s*°?C|temperature|conservar|almacenar/i }
];

const doc1ParasAll = enumerateParagraphsDetailed(doc1.content);

function scanDoc1(entry) {
  return doc1ParasAll.filter(p => entry.re.test(p.text));
}

function formatHits(hits) {
  if (hits.length === 0) return 'none found';
  const nums = hits.map(p => '¶' + (p.n != null ? p.n : '?')).join(', ');
  const snips = hits.slice(0, 2).map(p => `"${p.text.slice(0, 90)}${p.text.length > 90 ? '…' : ''}"`).join(' / ');
  return `${nums} — ${snips}`;
}

const presenceScanBlock = (() => {
  const lines = [
    `[WHOLE-PIL PRESENCE SCAN — deterministic keyword hits across ALL ${doc1ParasAll.length} DOC1 paragraphs (global ¶ numbers).`,
    ` Reliable for the exact keywords listed; a paraphrase may still exist without a hit.]`
  ];
  for (const e of TRIGGER_DICT) {
    const hits = scanDoc1(e);
    if (hits.length) lines.push(` - ${e.label}: ${formatHits(hits)}`);
  }
  for (const e of WARNING_TERMS) lines.push(` - ${e.label}: ${formatHits(scanDoc1(e))}`);
  lines.push(`[END PRESENCE SCAN]`);
  return lines.join('\n');
})();

// ── Deterministic excipient pre-screen from the QQ ingredient table ──
const qqDoc = otherDocs.find(d => /^QQ$|FORMULA/i.test(d.role || ''));
const excipientPreScreenBlock = (() => {
  if (!qqDoc) return `[EXCIPIENT PRE-SCREEN: no QQ/formula reference supplied — trigger matrix must be INCONCLUSIVE for composition-dependent rows; request Index #7.]`;
  const qqLines = qqDoc.content.split('\n');
  const removalNote = qqLines.map(stripPrefix).filter(l => /evaporat|removed|do not contribute|not present in the final/i.test(l));
  const rowRe = /TABLE_ROW:\s*\d+\.\s*=\s*([^|]+?)\s*\|\s*([^|]*?)\s*\|\s*([^|]*?)\s*\|\s*([^|]*?)\s*\|\s*(.*)$/i;
  const rows = [];
  const mandatoryIds = [];
  const crossTriggers = new Set();
  const compPara = doc1ParasAll.find(p => /other (components|ingredients|excipients)\s+(are|is)|excipients?\s+(are|is)\s*:/i.test(p.text));
  const compNo = compPara && compPara.n != null ? String(compPara.n).padStart(3, '0') : 'NNN';
  const kebab = (x) => String(x).toUpperCase().replace(/^COLOU?R\s+/, '').replace(/[^A-Z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  for (const l of qqLines) {
    const m = l.match(rowRe);
    if (!m) continue;
    const name = m[1].replace(/[@#]+/g, '').trim();
    const fn = m[5].trim();
    if (/active/i.test(fn)) continue;
    const qty = m[4].trim();
    const starred = /\*/.test(name);
    const cleanName = name.replace(/\*/g, '').trim();
    const noteNamesIt = removalNote.some(n => n.toLowerCase().includes(cleanName.toLowerCase()));
    let cls = 'RETAINED';
    if ((starred || noteNamesIt) && removalNote.length) cls = 'PROCESSING SOLVENT — QQ footnote states removal';
    else if (/q\.?\s*s/i.test(qty) && /solvent/i.test(fn)) cls = 'SOLVENT q.s. — no removal footnote (classify per §8.1)';
    const matches = TRIGGER_DICT.filter(e => e.re.test(cleanName)).map(e => e.label);
    if (cls === 'RETAINED') {
      mandatoryIds.push(`S6-EXC-${kebab(cleanName)}`);
      if (/^Sodium/.test(matches.find(m => /^Sodium/.test(m)) || '')) crossTriggers.add('SODIUM');
    } else if (/no removal footnote/.test(cls)) {
      mandatoryIds.push(`S6-P${compNo}-SOLVENT-${kebab(cleanName)} (separate finding: INCONCLUSIVE, Severity MINOR — QQ has no removal footnote for this solvent; do NOT include it in the footnoted-solvent finding or its action)`);
    }
    rows.push(` - ${cleanName} | qty/unit: ${qty || 'n/s'} mg | function: ${fn || 'n/s'} | class: ${cls} | candidate rows: ${matches.length ? matches.join('; ') : 'none in dictionary — screen manually'}`);
  }
  const header = qqLines.map(stripPrefix).find(l => /colou?rs?\s*:/i.test(l));
  return [
    `[EXCIPIENT PRE-SCREEN — deterministic parse of ${qqDoc.role} (DOC${qqDoc.docNum}). Floor, not ceiling: screen every ingredient yourself.]`,
    header ? ` Composition header: "${header.slice(0, 220)}"` : ` Composition header: not detected`,
    removalNote.length ? ` Removal footnote(s): ${removalNote.map(n => `"${n.slice(0, 200)}"`).join(' / ')}` : ` Removal footnote(s): none detected`,
    ...(rows.length ? rows : [' (no ingredient rows parsed — read the QQ table directly)']),
    ` [MANDATORY MATRIX ROWS — composition owner must emit every ID below, exactly as written:]`,
    ...mandatoryIds.map(id => `   ${id}`),
    ...[...crossTriggers].map(t => `   S6-EXC-${t} (cross-ingredient trigger: quantify per dose unit if data exist, else INCONCLUSIVE naming the missing input)`),
    `[END EXCIPIENT PRE-SCREEN]`
  ].join('\n');
})();

// ── Owner assignment ──
const chunkLabel = (c) => (c.chunkType === 'TITLE' ? 'Title' : `Section ${c.sectionNoPrinted}`) + (c.partCount ? ` (Part ${c.partIndex} of ${c.partCount})` : '');
let versionOwnerIdx = expandedChunks.findIndex(c => /version\s*:|date of (last )?revision/i.test(c.content));
if (versionOwnerIdx < 0) versionOwnerIdx = 0;
const sec6Idxs = expandedChunks.map((c, i) => (String(c.sectionNoPrinted) === '6' ? i : -1)).filter(i => i >= 0);
const ALLERGEN_TEXT_RE = /soya|soy\b|peanut|arachis|gluten|wheat|sesame|lecithin|sodium diet|alcohol content|paraben|sulphite|sulfite|aspartame|lactose|sucrose|sorbitol/i;
const borrowedOwnerIdxs = expandedChunks.map((c, i) => (String(c.sectionNoPrinted) === '2' && ALLERGEN_TEXT_RE.test(c.content) ? i : -1)).filter(i => i >= 0);
let compositionOwnerIdx = sec6Idxs.find(i => /other (components|ingredients|excipients)|composition|contains:/i.test(expandedChunks[i].content));
if (compositionOwnerIdx === undefined) compositionOwnerIdx = sec6Idxs.length ? sec6Idxs[0] : -1;

function ownerBlock(chunk, idx) {
  const d = [];
  const isLastPart = chunk.chunkType !== 'TITLE' && (!chunk.partCount || chunk.partIndex === chunk.partCount);
  const sec = String(chunk.sectionNoPrinted);
  if (chunk.chunkType === 'TITLE') {
    d.push('Document-wide checks (§6.1 Title row, §12): opening statements, six-section structure/order, product-name consistency (use presence scan), language vs destination market, prescription legend, and (Spanish leaflet only) the six Spanish section headings per §6.4 A.');
  }
  if (isLastPart) {
    d.push(`Reverse-coverage omission scan for Section ${sec} (§6.2) using ${chunk.partCount > 1 ? '[SECTION FULL PARAGRAPH INDEX] below' : 'this full section text'} plus the presence scan; report only SmPC items absent from the WHOLE PIL; never re-raise issues about paragraphs owned by other parts; emit S${sec}-RC-* findings and S${sec}-RC-COMPLETE.`);
  }
  if (borrowedOwnerIdxs.includes(idx)) d.push('Borrowed formulation warnings in THIS chunk\'s checklist only (§8.4): cross-check every excipient-allergy statement against QQ/FPMP using [EXCIPIENT PRE-SCREEN]. Raise one action per root issue.');
  if (sec === '3') d.push('Dose tables/statements in THIS chunk (§7): arithmetic_checks per row, strength existence, colour vs FPMP, subdivision evidence.');
  if (idx === compositionOwnerIdx) d.push('Composition owner (§8): final excipient declaration vs QQ (processing solvents), one S6-EXC-<INGREDIENT> finding per retained excipient/colourant, presentations vs packing specs + trade data (§9, §10), manufacturer block, insert-spec presence.');
  if (idx === versionOwnerIdx) d.push('Version/revision/provenance owner (§11): exactly one version finding + one revision-date finding + one MINOR CROSS_CHECK action.');
  return [
    `[OWNER RESPONSIBILITIES FOR THIS CALL]`,
    ...(d.length ? d.map(x => ` - ${x}`) : [' - No document-wide duties: paragraph pass and section checks only.']),
    ` Duties not listed belong to other calls — do not perform or duplicate them (no version/revision finding unless listed above).`,
    ` Allowed statuses: COMPLIANT, NON_COMPLIANT, COMPLIANT_ASSUMED, INCONCLUSIVE, SKIPPED. Model memory is not evidence.`,
    `[END OWNER RESPONSIBILITIES]`
  ].join('\n');
}

function sectionFullIndex(chunk) {
  if (!(chunk.partCount > 1) || chunk.partIndex !== chunk.partCount || !chunk.fullSectionContent) return '';
  const all = enumerateParagraphsDetailed(chunk.fullSectionContent);
  return [
    `[SECTION FULL PARAGRAPH INDEX — Section ${chunk.sectionNoPrinted}, all ${all.length} paragraphs across ${chunk.partCount} parts. For reverse-coverage presence ONLY; do not create paragraph findings for items outside this part's checklist.]`,
    ...all.map(p => ` ¶${p.n != null ? p.n : '?'}: ${p.text.slice(0, 180)}${p.text.length > 180 ? '…' : ''}`),
    `[END SECTION FULL PARAGRAPH INDEX]`
  ].join('\n');
}

function buildTaskInstruction(chunk, idx) {
  const lines = [];
  const paras = enumerateParagraphsDetailed(chunk.content);
  const checklistText = formatParagraphChecklist(paras);
  if (chunk.chunkType === 'TITLE') {
    lines.push(`[TASK: Audit the TITLE / OPENING BLOCK (all DOC1 text before Section 1). document_sequence_no: 0. Apply system message §5 to every item and §6.1 Title row.]`);
  } else {
    lines.push(`[TASK: Audit Section ${chunk.sectionNoPrinted} — "${chunk.sectionTitle}" — ONLY the DOC1 text in this chunk. document_sequence_no: ${chunk.documentSequenceNo}. Apply system message §5 to every item and §6.1 row "${chunk.sectionNoPrinted}".]`);
    if (chunk.partCount) {
      lines.push(` [PART ${chunk.partIndex} OF ${chunk.partCount}: the other parts are reviewed in separate calls. Do not create paragraph findings for paragraphs not in the checklist below. table_of_contents section_title = heading text only, never with a part suffix; include the heading entry only if the heading line is in this part.]`);
    }
  }
  lines.push('');
  lines.push(checklistText || ' No tagged paragraphs detected: enumerate this chunk\'s paragraphs yourself in reading order and number them L1, L2, …');
  lines.push('');
  lines.push(ownerBlock(chunk, idx));
  return lines.join('\n');
}

// ── 8. Build output items ───────────────────────────────────────────────
const output = [];

for (let idx = 0; idx < expandedChunks.length; idx++) {
  const chunk = expandedChunks[idx];
  const thisChunkLabel = chunk.chunkType === 'TITLE' ? 'Title' : `Section ${chunk.sectionNoPrinted} — ${chunk.sectionTitle}`;
  const thisChunkLabelWithPart = chunk.partCount ? `${thisChunkLabel} (Part ${chunk.partIndex} of ${chunk.partCount})` : thisChunkLabel;

  const contextHeaderParts = [
    `\n[PIL AUDIT CONTEXT]`,
    `[Chunk ${idx + 1} of ${totalChunks}]`,
    `[THIS CHUNK: ${thisChunkLabelWithPart}]`,
    `[ALL CHUNKS: ${allChunkLabels.join(' | ')}]`,
    `[DOC TYPE: PATIENT INFORMATION LEAFLET]`,
    // ── NEW (v2): present in every chunk, regardless of which section physically contains the version line ──
    `[DOCUMENT CONTROL METADATA (deterministic extraction; assessed ONLY by the owner call): version_code="${documentVersionControl.version_code || 'NOT FOUND'}", revision_date="${documentVersionControl.revision_date || 'NOT FOUND'}", version_owner="${chunkLabel(expandedChunks[versionOwnerIdx])}", composition_owner="${compositionOwnerIdx >= 0 ? chunkLabel(expandedChunks[compositionOwnerIdx]) : 'none detected'}"]`,
    `[FULL TABLE OF CONTENTS PREVIEW: ${JSON.stringify(tableOfContentsPreview)}]`,
    `[REFERENCE DOCS AVAILABLE IN THIS CHUNK: ${otherDocs.map(d => `DOC${d.docNum}(${d.role})`).join(', ') || 'none supplied'}]`,
    // Only the Title chunk raises this — it's a whole-document structural anomaly, not
    // tied to any one section, so raising it from every chunk would just multiply the
    // same finding across the merged report.
    ...(chunk.chunkType === 'TITLE' && sectionCountAnomalyNote ? [sectionCountAnomalyNote] : []),
    buildTaskInstruction(chunk, idx),
    '',
    presenceScanBlock,
    ...((idx === compositionOwnerIdx || borrowedOwnerIdxs.includes(idx)) ? ['', excipientPreScreenBlock] : []),
    ...(sectionFullIndex(chunk) ? ['', sectionFullIndex(chunk)] : []),
    ''
  ];

  const contextHeader = contextHeaderParts.join('\n');

  const fullMessage = preamble
    + contextHeader
    + doc1.header
    + `[CHUNK CONTENT: ${chunk.chunkType === 'TITLE' ? 'Title' : `Section ${chunk.sectionNoPrinted}`}${chunk.partCount ? ` (Part ${chunk.partIndex} of ${chunk.partCount})` : ''}]\n`
    + chunk.content.split('\n').filter((l) => !_isDeclaredLinkLine(l)).join('\n')
    + '\n'
    + sourceReferenceBlock
    + otherDocsText;

  output.push({
    json: {
      userMessage: fullMessage,
      docRoles,
      _batch: {
        chunkIndex: idx + 1,
        totalChunks,
        chunkType: chunk.chunkType,
        sectionNo: chunk.sectionNoPrinted,
        sectionTitle: chunk.sectionTitle,
        documentSequenceNo: chunk.documentSequenceNo,
        partIndex: chunk.partIndex || null,
        partCount: chunk.partCount || null,
        allChunkLabels,
        tableOfContentsPreview,
        documentVersionControl,
        docType: 'PIL',
        doc1Number,
        docRoles
      }
    }
  });
}

return output;