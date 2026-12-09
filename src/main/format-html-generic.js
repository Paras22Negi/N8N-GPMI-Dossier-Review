// n8n Code node: "Format HTML (generic)"
/**
 * =====================================================================================
 *  Format HTML (Literature Review)2 — n8n Code Node
 *  Matches the ACTUAL schema produced by Parse AI Response (Literature Review)2:
 *  report_title, product_details{api_name,generic_name,execution_date_time},
 *  api_name_secondary, dosage_form, strength, product_type, is_combination,
 *  documents_analyzed[], summary_index[], document_id_checks[], table_structure_checks[],
 *  entry_checks[].checks[], coverage_checks[], bibliography_checks[], formatting_checks[],
 *  arithmetic_checks[], cross_document_mismatches[], recommended_actions[],
 *  inconclusive_resolutions[], translation_consistency_checks[], summary{}, reviewer_remarks[]
 *
 *  This same JSON schema is shared by EVERY report this node formats (every
 *  product, every pass, every language) — only the field VALUES differ from
 *  run to run, never the field NAMES/shape. Because every builder below reads
 *  fields by name via get()/getArray() (with safe fallbacks for anything
 *  missing/empty/null) rather than assuming any particular product's content,
 *  this single Code node is meant to be used as-is for every file/report that
 *  comes out of Parse AI Response (Literature Review)2 — no per-product or
 *  per-pass branching needed. Swap the upstream data; this node does not
 *  change.
 *
 *  Outputs BOTH `html` and `formatted_report` (identical), since the shared
 *  "Prepare PDF" convergence node / "Generate PDF1" HTTP node reads
 *  $('Prepare PDF').first().json.formatted_report.
 *
 *  PRODUCT CODE (NEW)
 *  ---------------------------------------------------------------------------
 *  The Parse AI Response step does not carry the main document's product
 *  code, so this node reaches back to the "Extract and Prepare" node (the
 *  node that first parsed/extracted the main dossier document) and pulls the
 *  product code from there. Several common field-name shapes are checked, in
 *  order, so this keeps working even if the exact key used by "Extract and
 *  Prepare" varies slightly between pipelines:
 *    product_code, productCode, product_details.product_code,
 *    productDetails.productCode, main_document.product_code
 *  If "Extract and Prepare" is unreachable for any reason (renamed, not run
 *  in this branch, etc.) or none of the above keys are present, this falls
 *  back to any product_code already present on the current item's own data,
 *  then finally to an em dash — it never throws and never blocks report
 *  generation.
 *
 *  DYNAMIC IMAGE SUPPORT
 *  ---------------------------------------------------------------------------
 *  The AI/parsing step upstream may or may not attach images (e.g. a chemical
 *  structure diagram) to the payload, and it may attach them under any field
 *  name, at any depth (top-level, inside product_details, inside a specific
 *  entry_checks[] item, inside a check object, etc.), and in any common shape:
 *    - a data URI string:            "data:image/png;base64,iVBORw0KG..."
 *    - a raw base64 string:          "iVBORw0KG..." (magic-number sniffed)
 *    - an image URL:                 "https://.../structure.png"
 *    - an n8n-style binary object:   { data: "<base64>", mimeType, fileName }
 *    - a binary attachment on the input item itself ($input.first().binary)
 *  This code node scans the ENTIRE payload (and the item's binary data) for
 *  anything that looks like an image, and renders every image it finds into
 *  the report — no matter which field it arrived in. Images found inside a
 *  specific literature entry are shown on that entry's own card; every other
 *  image (product-level chemical structure, document-level figures, etc.) is
 *  shown in a dedicated "Supporting Images" section. Nothing needs to be
 *  hard-coded per field name for this to keep working as the schema evolves.
 * =====================================================================================
 */
// Defensive: every report run comes through this same node, so a missing/odd
// input item on any one file should degrade gracefully (empty report sections)
// rather than crash the whole workflow run.
const __firstItem = $input.first() || {};
const data = __firstItem.json || {};

// ---------------------------------------------------------------------------
// EXTRACT AND PREPARE NODE LOOKUP (for Product Code)
// ---------------------------------------------------------------------------
// Wrapped in try/catch because $('Node Name') throws if the node doesn't
// exist / wasn't executed on this branch — we never want that to break
// report generation, so an empty object is used as a safe fallback.
function getUpstreamNodeJson(nodeName) {
  try {
    const item = $(nodeName).first();
    return (item && item.json) || {};
  } catch (e) {
    return {};
  }
}
const extractAndPrepareData = getUpstreamNodeJson('Extract and Prepare');
// GATE already tells us the product code and the exact document name it
// classified as PRIMARY for this run (see "Build Pipeline Items" in
// GPMI-Review_gate / the "Webhook" node's body.primary_document here) —
// read that directly instead of re-guessing it from a filename. The
// resolvers below only fall back to filename-parsing if this is empty
// (e.g. a manual/test run through "Form Trigger for testing").
const webhookBody = getUpstreamNodeJson('Normalize Incoming Payload').body || {};

// ---------------------------------------------------------------------------
// HELPERS
// ---------------------------------------------------------------------------
function esc(v) {
  if (v === null || v === undefined || v === '') return '';
  const escaped = String(v)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
  // FIX: the AI sometimes embeds literal <sub>/<sup> markup inside otherwise
  // plain text -- e.g. a chemical formula written as "C<sub>14</sub>H<sub>10</sub>O4".
  // Escaping above (needed so any OTHER HTML the model writes can never break
  // the report layout) turned that into visible "<sub>14</sub>" tag text
  // instead of an actual subscript. Re-permit ONLY this small, closed,
  // attribute-free pair of formatting tags after escaping everything else --
  // nothing else in the string is trusted, so nothing else is re-permitted.
  return escaped.replace(/&lt;(\/?)(sub|sup)&gt;/gi, '<$1$2>');
}
function get(obj, path, fallback) {
  try {
    const val = path.split('.').reduce((o, k) => (o === null || o === undefined ? undefined : o[k]), obj);
    if (val === undefined || val === null || val === '') return fallback;
    return val;
  } catch (e) {
    return fallback;
  }
}
function getArray(obj, path) {
  const val = get(obj, path, []);
  return Array.isArray(val) ? val : [];
}
function cell(v) {
  if (v === null || v === undefined || v === '') return '—';
  if (Array.isArray(v)) return v.length ? v.map(esc).join('<br>') : '—';
  return esc(v);
}
// FIX: public_source/public_data are free-text fields that only SOMETIMES contain
// a real URL (e.g. "PubChem" has none; "Molecular Formula: ... — https://pubchem..."
// or a trained_data_note fallback like "ICH Q1A(R2): ... — MATCHES. Source: https://..."
// has one). The previous code unconditionally wrapped the ENTIRE public_source string
// in <a href="{public_source}">, which for a bare label like "PubChem" produced a
// broken href (not a URL at all), and for a full sentence produced a mangled href
// with the whole sentence stuffed into the href attribute — in both cases the text
// LOOKED like a link (blue, underlined) but did not go anywhere real. Meanwhile
// public_data, which actually follows a "value — URL" format, was rendered as
// plain non-clickable text. This extracts the first real URL substring (if any)
// and turns ONLY that substring into a working link, leaving the rest of the
// sentence as plain text; if no URL is present, the whole thing renders as plain
// text instead of a fake, non-functional link.
const URL_RE = /https?:\/\/[^\s<>"')]+/;
function linkifyIfUrl(v) {
  if (v === null || v === undefined || v === '') return '—';
  const str = String(v);
  const m = str.match(URL_RE);
  if (!m) return esc(str);
  const url = m[0];
  const before = str.slice(0, m.index);
  const after = str.slice(m.index + url.length);
  return `${esc(before)}<a href="${esc(url)}" target="_blank" rel="noopener" class="src-link">${esc(url)}</a>${esc(after)}`;
}
// FIX: the AI Agent is instructed to cite specific regulatory standards (ICH Q1A(R2),
// ICH Q1E, 21 CFR 211.166) by name inside free-text "reason"/"working" sentences
// (e.g. "...matches ICH Q1A(R2) Zone IVa. COMPLIANT_CONFIRMED..."), but it does not
// reliably also populate a separate trained_data_note/public_source field with the
// matching source URL — so linkifyIfUrl above (which only looks for a literal URL
// already present in the text) has nothing to find, and the standard name renders
// as plain, non-clickable text even though a citation IS being made. Rather than
// depend on the model to remember to attach a URL every time, this deterministically
// recognizes a small, explicitly-whitelisted set of standard names anywhere they
// appear in reason/working text and wraps ONLY that matched name in a real link to
// its known, fixed source URL — never a guessed or model-supplied one. Standards
// without a stable free public deep link (WHO TRS 953, BP 2022, USP-NF/USP) are
// deliberately NOT in this list and stay as plain text, per the same anti-hallucination
// principle used elsewhere: never fabricate a link for a source that doesn't have one.
const KNOWN_STANDARD_LINKS = [
  { re: /Q1A\s*ICH\s*standard\s*\(R2\)/gi, url: 'https://database.ich.org/sites/default/files/Q1A%28R2%29%20Guideline.pdf' },
  { re: /ICH\s*Q1A\s*\(R2\)/gi, url: 'https://database.ich.org/sites/default/files/Q1A%28R2%29%20Guideline.pdf' },
  { re: /ICH\s*Q1E\b/gi, url: 'https://database.ich.org/sites/default/files/Q1E%20Guideline.pdf' },
  { re: /21\s*CFR\s*211\.166/gi, url: 'https://www.ecfr.gov/current/title-21/chapter-I/subchapter-C/part-211/subpart-I/section-211.166' },
];
function linkifyStandards(v) {
  if (v === null || v === undefined || v === '') return '—';
  let remaining = String(v);
  let out = '';
  while (remaining.length) {
    let earliest = null;
    for (const p of KNOWN_STANDARD_LINKS) {
      p.re.lastIndex = 0;
      const m = p.re.exec(remaining);
      if (m && (earliest === null || m.index < earliest.index)) {
        earliest = { index: m.index, text: m[0], url: p.url };
      }
    }
    if (!earliest) {
      out += esc(remaining);
      break;
    }
    out += esc(remaining.slice(0, earliest.index));
    out += `<a href="${esc(earliest.url)}" target="_blank" rel="noopener" class="src-link">${esc(earliest.text)}</a>`;
    remaining = remaining.slice(earliest.index + earliest.text.length);
  }
  return out;
}
function listCell(v) {
  if (v === null || v === undefined || v === '') return '—';
  const arr = Array.isArray(v) ? v : [v];
  if (!arr.length) return '—';
  if (arr.length === 1) return esc(arr[0]);
  return `<ul class="cell-list">${arr.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`;
}
// Formats reference_file_data which may be:
//   - a plain string
//   - an array of strings
//   - an object whose keys are source names (e.g. SMPC, PIL) and values are
//     the extracted text for that source — rendered as "KEY: 'value'; KEY: 'value'"
function formatRefFileData(v) {
  if (v === null || v === undefined || v === '') return '—';
  if (typeof v === 'string') return esc(v);
  if (Array.isArray(v)) {
    if (!v.length) return '—';
    // Array items may themselves be objects or strings
    const parts = v.map((item) => {
      if (item === null || item === undefined) return '';
      if (typeof item === 'string') return esc(item);
      if (typeof item === 'object') {
        return Object.entries(item)
          .map(([k, val]) => `${esc(k)}: '${esc(String(val))}'`)
          .join('; ');
      }
      return esc(String(item));
    }).filter(Boolean);
    if (parts.length === 1) return parts[0];
    return `<ul class="cell-list">${parts.map((p) => `<li>${p}</li>`).join('')}</ul>`;
  }
  if (typeof v === 'object') {
    const entries = Object.entries(v);
    if (!entries.length) return '—';
    return esc(
      entries.map(([k, val]) => `${k}: '${String(val)}'`).join('; ')
    );
  }
  return esc(String(v));
}
function statusClass(status) {
  if (!status) return 'badge-neutral';
  const s = String(status).toUpperCase();
  if (['COMPLIANT', 'PASS', 'YES', 'OK', 'MATCH'].includes(s)) return 'badge-green';
  if (['COMPLIANT_ASSUMED', 'ASSUMED'].includes(s)) return 'badge-blue';
  if (['NON_COMPLIANT', 'NOT FOUND', 'NON-COMPLIANT', 'FAIL', 'NO', 'MISSING'].includes(s)) return 'badge-red';
  if (['INCONCLUSIVE', 'SKIPPED_CONDITIONAL', 'PARTIAL', 'REVIEW', 'PENDING', 'N/A'].includes(s)) return 'badge-amber';
  return 'badge-neutral';
}
function badge(status) {
  if (status === null || status === undefined || status === '') return '—';
  return `<span class="badge ${statusClass(status)}">${esc(String(status).replace(/_/g, ' '))}</span>`;
}
function tagClass(tag) {
  const t = String(tag).split(':')[0].trim().toUpperCase();
  if (t === 'MAJOR' || t === 'CRITICAL') return 'tag-major';
  if (t === 'MINOR') return 'tag-minor';
  return 'tag-neutral';
}
function tagRow(tags) {
  if (!tags || !tags.length) return '';
  return `<div class="tag-row">${tags.map((t) => `<span class="tag ${tagClass(t)}">${esc(t)}</span>`).join('')}</div>`;
}
function overallClass(status) {
  const s = String(status || '').toUpperCase();
  if (s === 'COMPLIANT' || s === 'PASS') return 'overall-green';
  if (s.includes('NON_COMPLIANT') || s === 'FAIL') return 'overall-red';
  return 'overall-amber';
}
function emptyRow(colSpan, message) {
  return `<tr><td class="empty-row" colspan="${colSpan}">${esc(message || 'None recorded.')}</td></tr>`;
}
function boolLabel(v) {
  return v === true ? 'Yes' : v === false ? 'No' : '—';
}
// The report's "generated at" timestamp must reflect when THIS report was produced,
// not any date supplied by the AI agent (which reflects document/model data, not
// generation time). Captured fresh every time this node runs.
// ── Shared IST timestamp helper ──────────────────────────────
// Use this everywhere instead of manual +5.5h offsets or plain UTC,
// so every report in the pipeline shows the same timezone/format.
function getISTTimestamp(d = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: 'numeric', minute: '2-digit', hour12: true,
  }).formatToParts(d).reduce((acc, p) => { acc[p.type] = p.value; return acc; }, {});
  const dateStr = `${parts.year}-${parts.month}-${parts.day}`;
  const ampm = parts.dayPeriod.replace(/\./g, '').toUpperCase(); // 'A.M.' -> 'AM'
  const timeStr = `${parts.hour}:${parts.minute} ${ampm}`;
  return { display: `${dateStr} ${timeStr} IST`, dateOnly: dateStr };
}

const { display: reportGeneratedAt } = getISTTimestamp();

// ---------------------------------------------------------------------------
// PRODUCT CODE RESOLUTION
// ---------------------------------------------------------------------------
// IMPORTANT: the product code is NOT a JSON field anywhere in this pipeline —
// it only ever exists as a numeric prefix on the ORIGINAL uploaded filename,
// e.g. "2192-Literature Review-12774.pdf" → product code "2192". So instead
// of looking for a product_code KEY (which doesn't exist upstream), this
// scans every place a filename could have survived to this point and pulls
// the leading number off of it.
//
// Priority order for where the filename might still be found:
//   1. Explicit product_code-ish JSON fields, in case a future pipeline
//      change starts emitting one directly — cheap to keep as a first check.
//   2. Binary attachment filenames on the "Extract and Prepare" node's own
//      output item (most reliable — that's the node that first touched the
//      raw uploaded file).
//   3. Binary attachment filename on the CURRENT item (in case it was
//      carried forward through binary data rather than JSON).
//   4. Common filename-shaped JSON fields on "Extract and Prepare" and on
//      the current item's data (filename, fileName, document_name, etc.),
//      including one level of nesting under product_details/file/document.
function extractLeadingCode(name) {
  if (!name || typeof name !== 'string') return '';
  // Strip any path and the file extension first.
  const base = name.split(/[\\/]/).pop().replace(/\.[a-z0-9]{2,5}$/i, '');
  // Leading run of 3+ digits followed by a separator, e.g. "2192-Literature..."
  const m = base.match(/^(\d{3,})[\s_-]/);
  return m ? m[1] : '';
}
function collectCandidateFilenames() {
  const names = [];
  const push = (v) => { if (typeof v === 'string' && v) names.push(v); };

  // Binary filenames (most reliable source — the raw upload's own name)
  try {
    const epItem = $('Extract and Prepare').first();
    if (epItem && epItem.binary) {
      Object.values(epItem.binary).forEach((b) => push(b && (b.fileName || b.filename)));
    }
  } catch (e) { /* node not reachable on this branch — ignore */ }
  if (__firstItem && __firstItem.binary) {
    Object.values(__firstItem.binary).forEach((b) => push(b && (b.fileName || b.filename)));
  }

  // Ground-truth primary-document filename, if present. "documents_analyzed" is
  // populated deterministically from the real document manifest (see the
  // "Documents Analyzed" table's own isPrimary logic below, which this mirrors) —
  // it's far more reliable than guessing from a generic top-level "name" field,
  // and unlike the binary lookup above it survives pipelines where the merge step
  // (not "Extract and Prepare") is the last node to see the real filename.
  [extractAndPrepareData, data].forEach((obj) => {
    const docs = getArray(obj, 'documents_analyzed');
    const primary = docs.find((d, idx) => String(d.role || '').toUpperCase() === 'PRIMARY' || Number(d.doc_id) === 1 || idx === 0);
    if (primary) { push(primary.filename); push(primary.document_name); }
  });

  // Common filename-shaped JSON fields
  const nameFields = ['filename', 'fileName', 'file_name', 'original_filename', 'originalFileName', 'document_name', 'documentName', 'name', 'main_file_name'];
  [extractAndPrepareData, data].forEach((obj) => {
    nameFields.forEach((f) => push(get(obj, f, '')));
    ['product_details', 'file', 'document', 'main_document'].forEach((container) => {
      const c = get(obj, container, null);
      if (c && typeof c === 'object') nameFields.forEach((f) => push(c[f]));
    });
  });

  return names;
}
function resolveProductCode() {
  // 1. GATE's webhook body carries product_code straight from GP_Master_Index —
  //    ground truth, no filename-parsing needed.
  const fromWebhook = get(webhookBody, 'product_code', '');
  if (fromWebhook) return fromWebhook;

  // 2. Explicit product_code-ish fields, if a pipeline ever starts emitting one.
  const explicitCandidates = [
    get(extractAndPrepareData, 'product_code', ''),
    get(extractAndPrepareData, 'productCode', ''),
    get(data, 'product_code', ''),
  ];
  const explicit = explicitCandidates.find((c) => c !== '' && c !== undefined && c !== null);
  if (explicit) return explicit;

  // 3. Derive it from whichever original filename survived to this point.
  const filenames = collectCandidateFilenames();
  for (const fn of filenames) {
    const code = extractLeadingCode(fn);
    if (code) return code;
  }
  return '';
}
const productCode = resolveProductCode();

// ---------------------------------------------------------------------------
// DYNAMIC REPORT TITLE (Product Name + Primary/Test Document Name)
// ---------------------------------------------------------------------------
// The visible report title must read "<Product Name> — <Primary/Test Document
// Name>" (e.g. "Levetiracetam — Literature Review") for every product and
// every document type this node ever formats, instead of the AI-authored
// report_title string, which varies in wording from pass to pass (e.g.
// "GPMI — Literature Review Review — Pass: E"). Both pieces are sourced from
// "Extract and Prepare" — the same node product code is read from above — so
// the title stays consistent regardless of how the AI agent phrases things.
function extractDocumentLabel(name) {
  if (!name || typeof name !== 'string') return '';
  const base = name.split(/[\\/]/).pop().replace(/\.[a-z0-9]{2,5}$/i, '');
  // "2591-Literature Review-12558" -> "Literature Review" (strip the leading
  // and trailing numeric codes around the separators, keep the human-readable
  // middle part — this is the same filename shape product code is parsed from).
  const withBothCodes = base.match(/^\d{3,}[\s_-]+(.+?)[\s_-]+\d+$/);
  if (withBothCodes) return withBothCodes[1].trim();
  // No trailing numeric suffix present — just strip a leading numeric code.
  const withLeadingCode = base.match(/^\d{3,}[\s_-]+(.+)$/);
  return (withLeadingCode ? withLeadingCode[1] : base).trim();
}
// FIX: excipient/raw-material COA passes (document_type e.g. "COA_PM") often leave
// product_details.api_name/generic_name blank — there's no "API" on a Sodium
// Chloride USP excipient COA — and "Extract and Prepare" may carry no usable
// product name either, so every candidate below resolved empty and the title
// silently fell back to the raw document_type code (e.g. just "COA_PM"). Every
// one of these documents still states its product name INSIDE the report body
// though: check_point values are written as "<Product Name>: <Field>" (e.g.
// "Sodium Chloride USP: Product Name"), and the AI Agent fills a literal
// test_data value for the check whose check_point ends in "Product Name". This
// mines that instead of leaving the title as just the document type code.
function getAllChecks(obj) {
  const out = [];
  ['document_id_checks', 'table_structure_checks', 'coverage_checks', 'bibliography_checks', 'formatting_checks'].forEach((k) => {
    getArray(obj, k).forEach((c) => out.push(c));
  });
  getArray(obj, 'entry_checks').forEach((entry) => {
    (Array.isArray(entry.checks) ? entry.checks : []).forEach((c) => out.push(c));
  });
  return out;
}
function findProductNameFromChecks(obj) {
  const checks = getAllChecks(obj);
  // 1. A check explicitly labeled "... Product Name" carries the real value in test_data.
  const explicit = checks.find((c) => /product name/i.test(String(c.check_point || '')) && c.test_data);
  if (explicit) return String(explicit.test_data).trim();
  // 2. Every check_point in a document/product-scoped report shares the same
  //    "<Product Name>: <Field>" prefix — reuse it if present and colon-separated.
  const withPrefix = checks.find((c) => /^[^:]{2,60}:\s*\S/.test(String(c.check_point || '')));
  if (withPrefix) return String(withPrefix.check_point).split(':')[0].trim();
  return '';
}
function resolveProductName() {
  const candidates = [
    // GATE's webhook body now carries a real human-readable product name
    // from GP_Master_Index (e.g. "Silver Sulfadiazine Cream USP 1% w/w"),
    // not just a Zoho record ID as before -- prefer it over anything the AI
    // review agent parsed out of the document text itself.
    get(webhookBody, 'generic_name', ''),
    get(extractAndPrepareData, 'product_name', ''),
    get(extractAndPrepareData, 'productName', ''),
    get(extractAndPrepareData, 'product_details.api_name', ''),
    get(extractAndPrepareData, 'product_details.generic_name', ''),
    get(extractAndPrepareData, 'productDetails.apiName', ''),
    get(extractAndPrepareData, 'api_name', ''),
    get(extractAndPrepareData, 'generic_name', ''),
    // Fall back to whatever Parse AI Response already carries, in case
    // "Extract and Prepare" is unreachable or didn't capture a product name.
    get(data, 'product_details.api_name', ''),
    get(data, 'product_details.generic_name', ''),
    // Last resort: mine the product name out of the checks themselves (see FIX above).
    findProductNameFromChecks(data),
  ];
  return candidates.find((c) => c) || '';
}
function resolvePrimaryDocumentName() {
  // GATE's webhook body already carries the primary document's real name
  // (e.g. "Literature Review") — it's what "Build Pipeline Items" classified
  // this run's primary document as, straight from GP_Master_Index. Prefer it
  // over guessing from a filename.
  const fromWebhook = get(webhookBody, 'primary_document.document_name', '');
  if (fromWebhook) return fromWebhook;

  // Reuse the same candidate-filename collection used for product code — it
  // already prioritizes "Extract and Prepare"'s own binary filename (the raw
  // upload's own name, and only the PRIMARY/test document's, never a
  // reference document's) over anything carried in JSON.
  const filenames = collectCandidateFilenames();
  for (const fn of filenames) {
    const label = extractDocumentLabel(fn);
    if (label) return label;
  }
  // Fall back to whatever Parse AI Response captured as the main file name.
  const mainFileName = get(data, 'main_file_name', '');
  if (mainFileName) return mainFileName;
  // FIX: some passes (e.g. excipient/raw-material COA checks) never populate
  // documents_analyzed, main_file_name, or any binary/filename a label can be
  // parsed from — but they do carry a document_type/product_type code (e.g.
  // "COA_PM") identifying what kind of report this is, the same role
  // main_file_name/documents_analyzed play for every other pass. Use that,
  // prettified, before giving up and falling back to report_title wholesale.
  const typeCode = get(data, 'document_type', '') || get(data, 'product_type', '');
  return typeCode ? String(typeCode).replace(/_/g, ' ') : '';
}
const productNameForTitle = resolveProductName();
const primaryDocumentNameForTitle = resolvePrimaryDocumentName();
const reportTitle =
  [productNameForTitle, primaryDocumentNameForTitle].filter(Boolean).join(' — ') ||
  get(data, 'report_title', 'GPMI Pharmaceutical Dossier Compliance Report');

// ---------------------------------------------------------------------------
// DYNAMIC IMAGE DISCOVERY
// ---------------------------------------------------------------------------
// Heuristic key-name hint used only to produce a nicer default label when no
// caption/title/name/filename is available alongside the image.
const IMAGE_KEY_HINT = /(image|structure|figure|photo|diagram|chem(ical)?_?structure|molecule|graphic|picture|img)/i;

// Sniff a raw (un-prefixed) base64 string's image type from its magic bytes.
function guessMimeFromBase64(str) {
  if (typeof str !== 'string') return null;
  if (str.startsWith('/9j/')) return 'image/jpeg';
  if (str.startsWith('iVBORw0KG')) return 'image/png';
  if (str.startsWith('R0lGOD')) return 'image/gif';
  if (str.startsWith('UklGR')) return 'image/webp';
  if (str.startsWith('PHN2Zy')) return 'image/svg+xml';
  if (str.startsWith('Qk0')) return 'image/bmp';
  return null;
}
function isLikelyBase64Image(str) {
  if (typeof str !== 'string' || str.length < 80) return false;
  return !!guessMimeFromBase64(str);
}
function isImageUrl(str) {
  return typeof str === 'string' && /^https?:\/\/\S+\.(png|jpe?g|gif|svg|webp|bmp)(\?\S*)?$/i.test(str.trim());
}
// Normalize any of the supported shapes (data URI, raw base64 string, image
// URL, or an n8n/binary-like object) into a usable <img src="...">.
function toImageSrc(value) {
  if (!value) return null;
  if (typeof value === 'string') {
    const v = value.trim();
    if (/^data:image\//i.test(v)) return v;
    if (isImageUrl(v)) return v;
    if (isLikelyBase64Image(v)) return `data:${guessMimeFromBase64(v)};base64,${v}`;
    return null;
  }
  if (typeof value === 'object' && !Array.isArray(value)) {
    const b64 = value.data || value.base64 || value.base64Data || value.content;
    if (typeof b64 === 'string' && b64.length > 0) {
      if (/^data:image\//i.test(b64)) return b64;
      const mime = value.mimeType || value.mime_type || value.contentType || guessMimeFromBase64(b64);
      if (mime && String(mime).startsWith('image/')) return `data:${mime};base64,${b64}`;
      if (!value.mimeType && !value.mime_type && !value.contentType && guessMimeFromBase64(b64)) {
        return `data:${guessMimeFromBase64(b64)};base64,${b64}`;
      }
    }
    if (typeof value.url === 'string' && isImageUrl(value.url)) return value.url;
  }
  return null;
}
// Recursively walk any node of the payload and collect every image-like value
// found, tagged with the dotted/bracketed path it was found at so callers can
// decide where in the report it belongs (e.g. path starting with
// "entry_checks[2]" belongs on that entry's card).
function collectImages(node, path, depth, results, visited) {
  if (node === null || node === undefined || depth > 10) return results;
  if (typeof node === 'object') {
    if (visited.has(node)) return results;
    visited.add(node);
  }
  if (Array.isArray(node)) {
    node.forEach((item, i) => collectImages(item, `${path}[${i}]`, depth + 1, results, visited));
    return results;
  }
  if (typeof node !== 'object') return results;
  // The node itself may BE an image-bearing object, e.g. { data, mimeType, fileName }.
  const directSrc = toImageSrc(node);
  if (directSrc) {
    results.push({
      path,
      label: node.caption || node.label || node.title || node.name || node.fileName || node.filename || (path.split(/[.\[]/).pop() || 'Image').replace(/_/g, ' '),
      src: directSrc,
    });
  }
  for (const key of Object.keys(node)) {
    const val = node[key];
    const childPath = `${path}.${key}`;
    if (typeof val === 'string') {
      const src = toImageSrc(val);
      if (src) {
        const captionKey = ['caption', 'label', 'title', 'name', 'description'].find((k) => typeof node[k] === 'string' && node[k]);
        results.push({
          path: childPath,
          label: (captionKey && node[captionKey]) || (IMAGE_KEY_HINT.test(key) ? key.replace(/_/g, ' ') : key.replace(/_/g, ' ')),
          src,
        });
        continue;
      }
    }
    if (val && typeof val === 'object') {
      collectImages(val, childPath, depth + 1, results, visited);
    }
  }
  return results;
}
// Binary attachments on the incoming item itself (n8n's own binary channel,
// separate from `json`) — e.g. an extracted chemical-structure image that a
// prior node attached as binary data rather than embedding it in JSON.
function collectBinaryImages(inputItem) {
  const out = [];
  const binary = inputItem && inputItem.binary;
  if (!binary || typeof binary !== 'object') return out;
  for (const key of Object.keys(binary)) {
    const b = binary[key];
    const mime = b && (b.mimeType || b.mime_type);
    if (!b || !mime || !String(mime).startsWith('image/')) continue;
    const src = b.data ? `data:${mime};base64,${b.data}` : null;
    if (src) {
      out.push({ path: `binary.${key}`, label: b.fileName || b.filename || key.replace(/_/g, ' '), src });
    }
  }
  return out;
}
function dedupeImages(images) {
  const seen = new Set();
  return images.filter((img) => {
    const key = img.src;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
const inputItem = __firstItem;
const discoveredImages = dedupeImages([
  ...collectImages(data, '', 0, [], new Set()),
  ...collectBinaryImages(inputItem),
]);
// Route each discovered image to exactly ONE place in the report, so nothing
// renders twice:
//   - an image inside a specific check object (entry_checks[i].checks[j], or
//     any of the generic check arrays) is already rendered inline on that
//     check's own card by checkCardHtml → skip it here.
//   - an image attached directly to an entry (but not to one of its checks)
//     renders on that entry's card.
//   - everything else (product-level, document-level, or anywhere else in
//     the payload) renders in the global "Supporting Images" section.
const GENERIC_CHECK_ARRAY_NAMES = [
  'document_id_checks',
  'table_structure_checks',
  'coverage_checks',
  'bibliography_checks',
  'formatting_checks',
];
const genericCheckArrayPattern = new RegExp(`^\\.(${GENERIC_CHECK_ARRAY_NAMES.join('|')})\\[(\\d+)\\]`);
const entryItself = /^\.entry_checks\[(\d+)\]$/;
const entryChildButNotChecks = /^\.entry_checks\[(\d+)\](?!\.checks\[)\./;
const entryOwnCheck = /^\.entry_checks\[(\d+)\]\.checks\[/;
const entryImagesByIndex = {};
const globalImages = [];
discoveredImages.forEach((img) => {
  if (entryOwnCheck.test(img.path) || genericCheckArrayPattern.test(img.path)) {
    // Already rendered inline on the owning check card — nothing further to do.
    return;
  }
  const m = img.path.match(entryItself) || img.path.match(entryChildButNotChecks);
  if (m) {
    const idx = m[1];
    if (!entryImagesByIndex[idx]) entryImagesByIndex[idx] = [];
    entryImagesByIndex[idx].push(img);
    return;
  }
  globalImages.push(img);
});
function imageCardHtml(img) {
  return `
    <div class="image-card">
      <img src="${esc(img.src)}" alt="${esc(img.label)}" class="image-card-img" />
      <div class="image-card-label">${esc(img.label)}</div>
    </div>`;
}
function buildImagesSection(images, title) {
  if (!images || !images.length) return '';
  return `
    <section class="section">
      <h2>${esc(title || 'Supporting Images')}</h2>
      <div class="image-card-list">
        ${images.map(imageCardHtml).join('')}
      </div>
    </section>`;
}
function imageCardListHtml(images) {
  if (!images || !images.length) return '';
  return `<div class="image-card-list image-card-list-inline">${images.map(imageCardHtml).join('')}</div>`;
}

// ---------------------------------------------------------------------------
// SECTION BUILDERS
// ---------------------------------------------------------------------------
function buildHeader() {
  // Fixed program-level title; reportTitle carries the dynamic per-run
  // subtitle: "<Product Name> — <Primary/Test Document Name>".
  return `
    <div class="report-header">
      <h1>GPMI PHARMACEUTICAL DOSSIER COMPLIANCE REPORT</h1>
      ${reportTitle ? `<div class="report-subtitle">${esc(reportTitle)}</div>` : ''}
    </div>`;
}
function buildNote() {
  // Optional free-text note (not part of the fixed schema, but supported if present)
  const note = get(data, 'note', '');
  if (!note) return '';
  return `<div class="note-box"><strong>Note:</strong> ${esc(note)}</div>`;
}
function buildProductDetails() {
  const pd = get(data, 'product_details', {});
  const rows = [
    ['API NAME', pd.api_name],
    ['GENERIC NAME', pd.generic_name],
    ['API (SECONDARY)', get(data, 'api_name_secondary', '')],
    ['PRODUCT CODE', productCode],
    ['DOSAGE FORM', get(data, 'dosage_form', '')],
    ['STRENGTH', get(data, 'strength', '')],
    ['PRODUCT TYPE', get(data, 'product_type', '')],
    ['COMBINATION PRODUCT', boolLabel(data.is_combination)],
    ['EXECUTION DATE/TIME', reportGeneratedAt],
  ];
  let rowsHtml = '';
  for (let i = 0; i < rows.length; i += 4) {
    const chunk = rows.slice(i, i + 4);
    rowsHtml += `<div class="detail-row">${chunk
      .map(([label, value]) => `
        <div class="detail-cell">
          <div class="detail-label">${label}</div>
          <div class="detail-value">${cell(value)}</div>
        </div>`)
      .join('')}</div>`;
  }
  return `
    <section class="section">
      <h2>Product Details</h2>
      <div class="detail-grid">${rowsHtml}</div>
    </section>`;
}
// Role and Index Reference are not reliably populated the same way across every
// document type's AI prompt (some emit role as PRIMARY/REFERENCE, others as a
// document-type code like "SPEC_FP"; index_reference is often left blank entirely,
// which is what was rendering as a bare "—" for every row in some reports). Every
// prompt in this pipeline treats DOC1 as the primary/test document under review and
// every other document as a reference document, and every filename follows the same
// "<code>-<Name>-<code>" convention product code is already parsed from above — so
// both columns are derived deterministically here instead of trusting whatever the
// AI happened to put in role/index_reference.
function buildDocumentsAnalyzed() {
  const headers = ['Doc ID', 'Document Name', 'Role', 'Index Reference'];

  // PRIMARY SOURCE: GATE's webhook body -- ground truth document list, order,
  // and index references straight from GP_Master_Index, independent of
  // whatever the AI Review Agent itself parsed. This is what lets a mismatch
  // between "what GATE actually sent" and "what the AI thinks it analyzed"
  // show up in the report instead of being silently hidden behind the AI's
  // own (sometimes wrong) documents_analyzed[]. Falls back to the AI's own
  // list only when webhookBody is empty -- e.g. manual/test runs through
  // "Form Trigger for testing", which never populate "Webhook".
  const webhookPrimary = get(webhookBody, 'primary_document', null);
  let bodyRows;
  if (webhookPrimary) {
    const webhookRefs = getArray(webhookBody, 'reference_documents');
    const rows = [
      { doc_id: 1, document_name: webhookPrimary.document_name, role_label: 'Test Document', index_reference: webhookPrimary.gpdl_reference },
      ...webhookRefs.map((r, idx) => ({
        doc_id: idx + 2,
        document_name: r.document_name,
        role_label: 'Reference Document',
        index_reference: r.gpdl_reference,
      })),
    ];
    bodyRows = rows
      .map(
        (d) => `
      <tr>
        <td>${cell(d.doc_id)}</td>
        <td>${cell(d.document_name)}</td>
        <td>${esc(d.role_label)}</td>
        <td>${cell(d.index_reference)}</td>
      </tr>`
      )
      .join('');
  } else {
    const docs = getArray(data, 'documents_analyzed');
    bodyRows = docs.length
      ? docs
          .map((d, idx) => {
            const rawName = d.document_name || d.filename || '';
            const displayName = extractDocumentLabel(rawName) || rawName;
            const isPrimary = String(d.role || '').toUpperCase() === 'PRIMARY' || Number(d.doc_id) === 1 || idx === 0;
            const roleLabel = isPrimary ? 'Test Document' : 'Reference Document';
            const indexRef = extractLeadingCode(d.filename || d.document_name || '') || d.index_reference || '';
            return `
      <tr>
        <td>${cell(d.doc_id)}</td>
        <td>${cell(displayName)}</td>
        <td>${esc(roleLabel)}</td>
        <td>${cell(indexRef)}</td>
      </tr>`;
          })
          .join('')
      : emptyRow(headers.length);
  }
  return `
    <section class="section">
      <h2>Documents Analyzed</h2>
      <table class="data-table">
        <thead><tr>${headers.map((h) => `<th>${h}</th>`).join('')}</tr></thead>
        <tbody>${bodyRows}</tbody>
      </table>
    </section>`;
}
function buildSummaryIndex() {
  const rows = getArray(data, 'summary_index');
  const headers = ['Section', 'Source', 'Check IDs', 'Status', 'Update'];
  const bodyRows = rows.length
    ? rows
        .map(
          (r) => `
      <tr>
        <td>${cell(r.section)}</td>
        <td>${cell(r.section_source)}</td>
        <td>${cell(Array.isArray(r.check_ids) ? r.check_ids.join(', ') : r.check_ids)}</td>
        <td>${badge(r.status)}</td>
        <td>${cell(r.update)}</td>
      </tr>`
        )
        .join('')
    : emptyRow(headers.length);
  const summary = get(data, 'summary', {});
  const overallStatus = get(summary, 'overall_status', 'N/A');
  const overallBanner = `
    <div class="overall-banner ${overallClass(overallStatus)}">
      OVERALL: ${esc(String(overallStatus).replace(/_/g, ' '))}
      &nbsp;|&nbsp; Ready for Submission: ${esc(boolLabel(summary.ready_for_submission) === '—' ? summary.ready_for_submission : (summary.ready_for_submission ? 'YES' : 'NO'))}
      &nbsp;|&nbsp; Risk: ${esc(get(summary, 'regulatory_query_risk', '—'))}
      &nbsp;|&nbsp; Total Checks: ${esc(get(summary, 'total_checks', '—'))}
    </div>`;
  return `
    <section class="section">
      <h2>Summary Index</h2>
      <table class="data-table">
        <thead><tr>${headers.map((h) => `<th>${h}</th>`).join('')}</tr></thead>
        <tbody>${bodyRows}</tbody>
      </table>
      ${overallBanner}
    </section>`;
}
// Shared card renderer used by document_id_checks, table_structure_checks,
// coverage_checks, bibliography_checks, formatting_checks, and each
// entry's own checks[]: { id, check_point, test_data, status,
// reference_document_name, reference_file_data, public_source, public_data, reason }
function checkCardStatusClass(status) {
  const map = { 'badge-green': 'cc-green', 'badge-blue': 'cc-blue', 'badge-red': 'cc-red', 'badge-amber': 'cc-amber', 'badge-neutral': 'cc-neutral' };
  return map[statusClass(status)] || 'cc-neutral';
}
// Renders one labeled field row, e.g. "Test Data: Tobramycin in ophthalmology",
// matching the column headers from the table view (Test Data / Reference Doc /
// Reference File Data / Public Source / Public Data / Reason). Status is not
// repeated here since it's already shown as the colored badge above.
function fieldRow(label, valueHtml, strong) {
  return `<div class="field-row"><span class="field-label">${esc(label)}:</span> <span class="field-value${strong ? ' field-value-strong' : ''}">${valueHtml}</span></div>`;
}
function checkCardHtml(c) {
  const cardCls = checkCardStatusClass(c.status);
  const rows = [];
  if (c.test_data) rows.push(fieldRow('Test Data', cell(c.test_data), true));
  const hasRefDoc =
    (Array.isArray(c.reference_document_name) ? c.reference_document_name.length > 0 : !!c.reference_document_name);
  if (hasRefDoc) rows.push(fieldRow('Reference Doc', listCell(c.reference_document_name)));
  const hasRefFile =
    (Array.isArray(c.reference_file_data) ? c.reference_file_data.length > 0 : !!c.reference_file_data);
  if (hasRefFile) rows.push(fieldRow('Reference File Data', formatRefFileData(c.reference_file_data)));
  if (c.public_source) rows.push(fieldRow('Public Source', linkifyIfUrl(c.public_source)));
  if (c.public_data) rows.push(fieldRow('Public Data', linkifyIfUrl(c.public_data)));
  if (c.reason) rows.push(fieldRow('Reason', linkifyStandards(c.reason)));
  // Any image attached directly to this individual check object (e.g. a
  // chemical-structure image referenced by a specific check) renders inline
  // on the card itself.
  const checkImages = collectImages(c, '', 0, [], new Set());
  return `
    <div class="check-card ${cardCls}">
      <div class="check-card-top">
        ${badge(c.status)}
        <span class="check-idlabel"><strong>${esc(c.id)}</strong>${c.check_point ? ' — ' + esc(c.check_point) : ''}</span>
      </div>
      ${rows.join('')}
      ${imageCardListHtml(checkImages)}
    </div>`;
}
function emptyCardMessage(message) {
  return `<div class="check-card cc-neutral empty-card">${esc(message || 'None recorded.')}</div>`;
}
// Entry-level accent color reflects the worst status among that entry's own checks,
// same signal the old dark section-bar conveyed, now shown as a colored left border
// on the whole entry card instead.
function entryAccentClass(checks) {
  const norm = (s) => String(s || '').toUpperCase();
  if (checks.some((c) => ['NON_COMPLIANT', 'NON-COMPLIANT', 'FAIL', 'NOT FOUND', 'MISSING'].includes(norm(c.status)))) return 'entry-nc';
  if (checks.some((c) => ['INCONCLUSIVE', 'SKIPPED_CONDITIONAL', 'PARTIAL', 'REVIEW', 'PENDING', 'N/A'].includes(norm(c.status)))) return 'entry-inc';
  return '';
}
function buildGenericCheckTable(title, rows) {
  const cardsHtml = rows.length ? rows.map(checkCardHtml).join('') : emptyCardMessage();
  return `
    <section class="section">
      <h2>${esc(title)}</h2>
      <div class="check-card-list">${cardsHtml}</div>
    </section>`;
}
function buildEntryChecks() {
  const entries = getArray(data, 'entry_checks');
  if (!entries.length) {
    return `
      <section class="section">
        <h2>Per-Entry Checks</h2>
        <div class="check-card-list">${emptyCardMessage()}</div>
      </section>`;
  }
  const sections = entries
    .map((entry, idx) => {
      const checks = Array.isArray(entry.checks) ? entry.checks : [];
      const tags = [];
      if (entry.is_pk_study) tags.push('PK Study');
      if (entry.is_efficacy_study) tags.push('Efficacy Study');
      if (entry.is_safety_study) tags.push('Safety Study');
      if (entry.is_special_population) tags.push('Special Population');
      // Any image discovered anywhere inside this entry object (e.g. a
      // chemical-structure figure attached to this literature entry) renders
      // directly on the entry's own card — dynamically, regardless of which
      // field it arrived under.
      const entryImages = entryImagesByIndex[String(idx)] || [];
      return `
      <section class="section entry-section">
        <div class="entry-card ${entryAccentClass(checks)}">
          <div class="entry-title">Entry #${esc(entry.entry_number)}</div>
          <div class="entry-meta-block">
            <div><span class="meta-label">Title:</span> ${esc(entry.title || '(untitled)')}</div>
            ${entry.authors ? `<div><span class="meta-label">Authors:</span> ${esc(entry.authors)}</div>` : ''}
            ${entry.doi_url ? `<div><span class="meta-label">DOI/URL:</span> <a href="${esc(entry.doi_url)}" target="_blank" rel="noopener" class="src-link">${esc(entry.doi_url)}</a></div>` : ''}
          </div>
          ${tagRow(tags)}
          ${imageCardListHtml(entryImages)}
          <div class="check-card-list">
            ${checks.length ? checks.map(checkCardHtml).join('') : emptyCardMessage()}
          </div>
        </div>
      </section>`;
    })
    .join('');
  return sections;
}
function buildArithmeticChecks() {
  const rows = getArray(data, 'arithmetic_checks');
  const headers = ['Check', 'Expected', 'Calculated', 'Status', 'Working'];
  const bodyRows = rows.length
    ? rows
        .map(
          (a) => `
      <tr>
        <td>${cell(a.check)}</td>
        <td>${cell(a.expected)}</td>
        <td>${cell(a.calculated)}</td>
        <td>${badge(a.status)}</td>
        <td>${linkifyStandards(a.working)}</td>
      </tr>`
        )
        .join('')
    : emptyRow(headers.length);
  return `
    <section class="section">
      <h2>Arithmetic Verification</h2>
      <table class="data-table">
        <thead><tr>${headers.map((h) => `<th>${h}</th>`).join('')}</tr></thead>
        <tbody>${bodyRows}</tbody>
      </table>
    </section>`;
}
function buildCrossDocumentMismatches() {
  const rows = getArray(data, 'cross_document_mismatches');
  const headers = ['Property', 'Document Value', 'Ref Doc', 'Ref Value', 'Public Data', 'Impact'];
  const bodyRows = rows.length
    ? rows
        .map(
          (m) => `
      <tr>
        <td>${cell(m.property)}</td>
        <td>${cell(m.document_value)}</td>
        <td>${cell(m.ref_doc_index)}</td>
        <td>${cell(m.ref_value)}</td>
        <td>${linkifyIfUrl(m.public_data)}</td>
        <td>${cell(m.impact)}</td>
      </tr>`
        )
        .join('')
    : emptyRow(headers.length);
  return `
    <section class="section">
      <h2>Cross-Document Mismatches</h2>
      <table class="data-table">
        <thead><tr>${headers.map((h) => `<th>${h}</th>`).join('')}</tr></thead>
        <tbody>${bodyRows}</tbody>
      </table>
    </section>`;
}
function buildRecommendedActions() {
  const rows = getArray(data, 'recommended_actions');
  const headers = ['Issue', 'Error in Document', 'Error Value', 'Correct Value', 'Supporting Documents', 'Action', 'Priority'];
  const bodyRows = rows.length
    ? rows
        .map(
          (r) => `
      <tr>
        <td>${cell(r.issue)}</td>
        <td>${cell(r.error_in_document)}</td>
        <td>${cell(r.error_value)}</td>
        <td>${cell(r.correct_value)}</td>
        <td>${listCell(r.supporting_documents)}</td>
        <td>${cell(r.action)}</td>
        <td>${r.priority ? `<span class="tag ${tagClass(r.priority)}">${esc(r.priority)}</span>` : '—'}</td>
      </tr>`
        )
        .join('')
    : emptyRow(headers.length);
  return `
    <section class="section">
      <h2>Recommended Actions</h2>
      <table class="data-table">
        <thead><tr>${headers.map((h) => `<th>${h}</th>`).join('')}</tr></thead>
        <tbody>${bodyRows}</tbody>
      </table>
    </section>`;
}
function buildInconclusiveResolutions() {
  const rows = getArray(data, 'inconclusive_resolutions');
  if (!rows.length) return ''; // optional section — omit entirely if empty
  const headers = ['Document Needed', 'Reason', 'Affected Items', 'Items Count'];
  const bodyRows = rows
    .map(
      (r) => `
      <tr>
        <td>${cell(r.document_needed)}</td>
        <td>${linkifyStandards(r.reason)}</td>
        <td>${listCell(r.affected_items)}</td>
        <td>${cell(r.items_count)}</td>
      </tr>`
    )
    .join('');
  return `
    <section class="section">
      <h2>Inconclusive — Documents Needed</h2>
      <table class="data-table">
        <thead><tr>${headers.map((h) => `<th>${h}</th>`).join('')}</tr></thead>
        <tbody>${bodyRows}</tbody>
      </table>
    </section>`;
}
function buildTranslationConsistency() {
  const rows = getArray(data, 'translation_consistency_checks');
  if (!rows.length) return ''; // only populated on Spanish pass — omit if empty
  const headers = ['Field', 'English Value', 'Spanish Value', 'Status', 'Reason'];
  const bodyRows = rows
    .map(
      (t) => `
      <tr>
        <td>${cell(t.field)}</td>
        <td>${cell(t.english_value)}</td>
        <td>${cell(t.spanish_value)}</td>
        <td>${badge(t.status)}</td>
        <td>${linkifyStandards(t.reason)}</td>
      </tr>`
    )
    .join('');
  return `
    <section class="section">
      <h2>EN–ES Translation Consistency</h2>
      <table class="data-table">
        <thead><tr>${headers.map((h) => `<th>${h}</th>`).join('')}</tr></thead>
        <tbody>${bodyRows}</tbody>
      </table>
    </section>`;
}
function buildReviewerRemarks() {
  const remarks = getArray(data, 'reviewer_remarks');
  if (!remarks.length) return '';
  return `
    <section class="section">
      <h2>Reviewer Remarks</h2>
      <ol class="remarks-list">
        ${remarks.map((r) => `<li>${esc(r)}</li>`).join('')}
      </ol>
    </section>`;
}
// ---------------------------------------------------------------------------
// CSS
// ---------------------------------------------------------------------------
const CSS = `
  * { box-sizing: border-box; }
  body {
    font-family: Arial, Helvetica, sans-serif;
    color: #1f2937;
    margin: 0;
    padding: 0;
    background: #ffffff;
    font-size: 13px;
    line-height: 1.45;
  }
  html, body { margin: 0; padding: 0; }
  .page-wrap { width: 100%; padding: 24px 24px 40px; }
  /* On-screen viewing (e.g. the plain .html file from "Generate HTML1", or this
     file opened directly in a browser) should fill the window like every other
     report in this pipeline, not sit in a fixed print-page-width column. The
     180mm A4-print-area width is only needed so Generate PDF1's render service
     paginates correctly -- confined to @media print so it never affects
     on-screen display. */
  @media print {
    html, body { width: 180mm; margin: 0 auto; }
    .page-wrap { max-width: 180mm; padding: 0 0 40px; }
  }
  .report-header { background: #16233f; color: #ffffff; text-align: center; padding: 28px 20px 24px; }
  .report-header h1 { margin: 0 0 6px 0; font-size: 26px; letter-spacing: 0.5px; }
  .report-subtitle { font-size: 14px; color: #c9d3e6; }
  .note-box {
    background: #fff8e1; border: 1px solid #f0d98c; color: #6b5410;
    margin: 20px 24px 0; padding: 14px 18px; border-radius: 4px; font-size: 12.5px;
  }
  .section { margin: 24px 10px 0; }
  .section h2 {
    font-size: 17px; margin: 0 0 10px 0; padding-bottom: 6px;
    border-bottom: 2px solid #16233f; color: #16233f;
  }
  .detail-grid { border: 1px solid #e2e5ea; border-radius: 4px; overflow: hidden; }
  .detail-row { display: flex; border-bottom: 1px solid #e2e5ea; }
  .detail-row:last-child { border-bottom: none; }
  .detail-cell { flex: 1; padding: 10px 16px; border-right: 1px solid #e2e5ea; }
  .detail-cell:last-child { border-right: none; }
  .detail-label { font-size: 10.5px; font-weight: bold; color: #4b5563; letter-spacing: 0.4px; margin-bottom: 3px; }
  .detail-value { font-size: 13px; color: #111827; }
  table.data-table {
    width: 100%; table-layout: fixed; border-collapse: collapse; border: 1px solid #e2e5ea;
  }
  table.data-table th {
    background: #16233f; color: #ffffff; text-align: left; padding: 9px 12px;
    font-size: 11.5px; letter-spacing: 0.3px;
    overflow-wrap: break-word; word-break: break-word;
  }
  table.data-table td {
    padding: 10px 12px; border-top: 1px solid #e9ecf1; vertical-align: top; font-size: 12.5px;
    overflow-wrap: break-word; word-break: break-word; white-space: normal;
  }
  table.data-table tr:nth-child(even) td { background: #fafbfc; }
  .empty-row { text-align: center; font-style: italic; color: #9aa1ab; padding: 16px !important; }
  /* Check cards — replaces the old 7-column table for Test Data / Status /
     Reference Doc / Reference File Data / Public Source / Public Data / Reason.
     Same underlying fields, rendered as a stacked card per check instead of a
     table row, matching the reference layout. */
  .check-card-list { display: flex; flex-direction: column; gap: 8px; margin-top: 4px; }
  .check-card {
    border-radius: 6px; padding: 8px 12px; background: #fafbfc;
    border-left: 4px solid #9aa1ab; font-size: 11px;
  }
  .check-card.cc-green  { border-left-color: #2fa360; }
  .check-card.cc-blue   { border-left-color: #2c7be5; }
  .check-card.cc-red    { border-left-color: #d9534f; background: #fdecea; }
  .check-card.cc-amber  { border-left-color: #e0a638; background: #fff8e6; }
  .check-card.cc-neutral{ border-left-color: #9aa1ab; }
  .check-card-top { display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; margin-bottom: 4px; }
  .check-idlabel { font-size: 12px; color: #16233f; }
  .field-row { font-size: 10.5px; color: #374151; margin: 3px 0; overflow-wrap: anywhere; word-break: break-word; }
  .field-label { font-weight: bold; color: #16233f; }
  .field-value-strong { font-weight: bold; color: #111827; }
  .src-link { color: #2c7be5; text-decoration: underline; }
  .check-reason { font-size: 10px; color: #6b7280; margin-top: 4px; }
  .empty-card { font-style: italic; color: #9aa1ab; text-align: center; }
  /* Entry cards — one per literature entry, colored left border reflects the worst
     status among that entry's own checks (green = all compliant/assumed,
     amber = inconclusive present, red = non-compliant present). */
  .entry-section { margin-top: 24px; }
  .entry-card {
    border: 1px solid #e2e5ea; border-left: 5px solid #2fa360; border-radius: 8px;
    padding: 16px 18px; background: #ffffff;
  }
  .entry-card.entry-nc  { border-left-color: #d9534f; }
  .entry-card.entry-inc { border-left-color: #e0a638; }
  .entry-title {
    font-size: 16px; font-weight: bold; color: #16233f; margin: 0 0 10px;
    padding-bottom: 8px; border-bottom: 1px solid #e2e5ea;
  }
  .entry-meta-block { font-size: 11.5px; color: #374151; margin-bottom: 10px; }
  .entry-meta-block div { margin-bottom: 3px; overflow-wrap: break-word; }
  .meta-label { font-weight: bold; color: #16233f; }
  .cell-list { margin: 0; padding-left: 16px; }
  .badge {
    display: inline-block; padding: 3px 10px; border-radius: 3px; font-weight: bold;
    font-size: 11px; color: #ffffff; letter-spacing: 0.3px; white-space: nowrap;
  }
  .badge-green  { background: #2fa360; }
  .badge-blue   { background: #2c7be5; }
  .badge-red    { background: #d9534f; }
  .badge-amber  { background: #e0a638; }
  .badge-neutral{ background: #9aa1ab; }
  .overall-banner {
    margin-top: 14px; padding: 14px; text-align: center; color: #ffffff;
    font-weight: bold; font-size: 14px; border-radius: 4px; letter-spacing: 0.3px;
  }
  .overall-green { background: #2fa360; }
  .overall-red   { background: #d9534f; }
  .overall-amber { background: #e0a638; }
  .tag-row { margin-top: 6px; margin-bottom: 6px; }
  .tag {
    display: inline-block; border: 1px solid #c7cdd6; color: #4b5563; background: #f5f6f8;
    font-size: 10px; padding: 2px 7px; border-radius: 3px; margin: 2px 4px 2px 0;
  }
  .tag-major { border-color: #e0a638; color: #92600f; background: #fdf3e0; }
  .tag-minor { border-color: #c7cdd6; color: #4b5563; background: #f5f6f8; }
  .tag-neutral { border-color: #c7cdd6; color: #4b5563; background: #f5f6f8; }
  .remarks-list { margin: 0; padding-left: 20px; }
  .remarks-list li { margin-bottom: 6px; }
  /* Dynamically-discovered images (e.g. chemical structure diagrams) — rendered
     wherever they were found: on the entry/check card that owns them, or in the
     global "Supporting Images" section for anything else in the document. */
  .image-card-list {
    display: flex; flex-wrap: wrap; gap: 12px; margin: 10px 0;
  }
  .image-card-list-inline { margin: 8px 0 10px; }
  .image-card {
    border: 1px solid #e2e5ea; border-radius: 6px; padding: 8px; background: #ffffff;
    text-align: center; width: 220px;
  }
  .image-card-img {
    max-width: 100%; max-height: 260px; object-fit: contain; display: block; margin: 0 auto 6px;
  }
  .image-card-label {
    font-size: 10.5px; color: #4b5563; word-break: break-word;
  }
  @media print {
    /* Do NOT apply page-break-inside:avoid to .section/.entry-card/.report-header —
       an entry section (title + meta + up to 6 check-cards) is routinely taller than
       a single printed page. Forcing "never break this block" on something taller
       than one page is what caused entries to be dropped/clipped unpredictably by
       the PDF renderer. Only protect elements small enough to always fit on one page. */
    .check-card { page-break-inside: avoid; break-inside: avoid; }
    .detail-row { page-break-inside: avoid; break-inside: avoid; }
    table.data-table tr { page-break-inside: avoid; break-inside: avoid; }
    .image-card { page-break-inside: avoid; break-inside: avoid; }
  }
`;
// ---------------------------------------------------------------------------
// ASSEMBLE
// ---------------------------------------------------------------------------
const bodyHtml = `
  <div class="page-wrap">
    ${buildHeader()}
    ${buildNote()}
    ${buildProductDetails()}
    ${buildImagesSection(globalImages, 'Supporting Images & Chemical Structures')}
    ${buildDocumentsAnalyzed()}
    ${buildSummaryIndex()}
    ${buildGenericCheckTable('Document Identity Checks', getArray(data, 'document_id_checks'))}
    ${buildGenericCheckTable('Table Structure Checks', getArray(data, 'table_structure_checks'))}
    ${buildEntryChecks()}
    ${buildGenericCheckTable('Coverage Checks', getArray(data, 'coverage_checks'))}
    ${buildGenericCheckTable('Bibliography Checks', getArray(data, 'bibliography_checks'))}
    ${buildGenericCheckTable('Formatting Checks', getArray(data, 'formatting_checks'))}
    ${buildArithmeticChecks()}
    ${buildCrossDocumentMismatches()}
    ${buildRecommendedActions()}
    ${buildInconclusiveResolutions()}
    ${buildTranslationConsistency()}
    ${buildReviewerRemarks()}
  </div>`;
const pageTitle = reportTitle;
const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<title>${esc(pageTitle)}</title>
<style>${CSS}</style>
</head>
<body>
${bodyHtml}
</body>
</html>`;
// ---------------------------------------------------------------------------
// OUTPUT
// ---------------------------------------------------------------------------
// Required naming convention: {GPDL No.}_{Title}_REPORT_{GPMI No./Product code}, where
// Title is derived from the WEBHOOK'S document_name (e.g. "COA for Packing
// Materials" -> "COA_FOR_PACKING_MATERIALS") — NOT from GATE's role/pipeline_key
// classification token (e.g. "COA_PACKING"), which is a derived/inferred code,
// not the document's real name. All pieces come straight off GATE's webhook
// body — the one place they're ground truth for this run — with the old
// filename-derived heuristics kept only as a fallback for branches that don't
// go through GATE (e.g. manual/test runs via "Form Trigger for testing").
const gpdlNoForFile = (get(webhookBody, 'primary_document.gpdl_reference', '') || 'NA').toString().replace(/[^a-z0-9]+/gi, '_');
const titleForFile = (
  primaryDocumentNameForTitle ||
  get(webhookBody, 'primary_document.role', '') ||
  get(data, 'document_type', '') ||
  get(data, 'product_type', '') ||
  'Report'
).toString().toUpperCase().replace(/[^A-Z0-9]+/g, '_');
const productNoForFile = (productCode || 'NA').toString().replace(/[^a-z0-9]+/gi, '_');
const fileName = `${gpdlNoForFile}_${titleForFile}_REPORT_${productNoForFile}.pdf`;
return [
  {
    json: {
      ...data,          // preserve every original field for any downstream node
      html,
      formatted_report: html,   // <-- required: "Prepare PDF" / "Generate PDF1" read this key
      pdf_filename: fileName,
      product_code: productCode,        // surfaced for any downstream node (e.g. Zoho upload naming)
      images_found_count: discoveredImages.length, // useful for debugging upstream image attachment
    },
  },
];

