// n8n Code node: "Extract & Prepare"
const zlib = require("zlib");

 // ── ROLE AUTO-DETECTION FROM FILENAME ─────────────────────
const ROLE_MAP = [
  { pattern: /method\s+of\s+analysis\s+of\s+finished/i, role: "METHOD_ANALYSIS_FP" },
  { pattern: /analytical\s+method\s+validation.*assay/i, role: "AMV_ASSAY" },
  { pattern: /analytical\s+method.*validation.*report.*micro|validation\s+report.*micro/i, role: "AMV_REPORT_MICRO" },
  { pattern: /analytical\s+method.*validation.*protocol.*micro|validation\s+protocol.*micro/i, role: "AMV_PROTOCOL_MICRO" },
  { pattern: /analytical\s+method.*validation.*microbiology/i, role: "AMV_MICRO" },
  { pattern: /analytical\s+method\s+validation.*protocol.*sterility|sterility\s+method\s+validation/i, role: "AMV_PROTOCOL_STERILITY" },
  { pattern: /analytical\s+method\s+validation.*report.*sterility/i, role: "AMV_REPORT_STERILITY" },
  { pattern: /analytical\s+method.*validation.*protocol.*\bbet\b/i, role: "AMV_PROTOCOL_BET" },
  { pattern: /analytical\s+method.*validation.*report.*\bbet\b/i, role: "AMV_REPORT_BET" },
  { pattern: /analytical\s+method.*validation.*(?:report|protocol).*dissolution|validation\s+(?:report|protocol).*dissolution/i, role: "AMV_REPORT_DISSOLUTION" },
  { pattern: /analytical\s+method.*validation.*report.*related\s+substance/i, role: "AMV_REPORT_RELATED_SUBSTANCE" },
  { pattern: /analytical\s+method.*validation.*protocol.*related\s+substance/i, role: "AMV_PROTOCOL_RELATED_SUBSTANCE" },
  { pattern: /finish\s+product\s+release/i, role: "FP_RELEASE" },
  { pattern: /qualitative.*quantitative/i, role: "QQ" },
  { pattern: /specifications?\s+of\s+finished/i, role: "SPEC_FP" },
  // Zone IVB variants sit ABOVE their plain counterparts: the plain patterns have no zone qualifier and would also match IVB titles.
  { pattern: /\bstability\s+protocols?\s+and\s+reports?\s+for\s+(?:finished\s+products?|fp)\s+zone\s*(?:iv\s*b|4\s*b)\b/i, role: "STABILITY_FP_4B" },
  { pattern: /\bstability\s+protocols?\s+and\s+reports?\s+for\s+(?:api|active\s+pharmaceutical\s+ingredient)\s+zone\s*(?:iv\s*b|4\s*b)\b/i, role: "STABILITY_API_4B" },
  { pattern: /\bstability\s+protocols?\s+and\s+reports?\s+for\s+(?:finished\s+products?|fp)\b/i, role: "STABILITY_FP" },
  { pattern: /\bstability\s+protocols?\s+and\s+reports?\s+for\s+(?:api|active\s+pharmaceutical\s+ingredient)\b/i, role: "STABILITY_API" },
  { pattern: /coa\s+(for|of)\s+finished/i, role: "COA_FINISHED" },
  { pattern: /specification\s+of\s+excipients/i, role: "EXCIPIENT_SPEC" },
  { pattern: /coa\s+of\s+excipients/i, role: "COA_EXCIPIENTS" },
  { pattern: /manufacturing\s+process/i, role: "FPMP" },
  { pattern: /coa\s+for\s+api/i, role: "COA_API" },
  { pattern: /specifications?\s+of\s+api/i, role: "API_SPEC" },
  { pattern: /method\s+of\s+analysis\s+of\s+api/i, role: "METHOD_ANALYSIS_API" },
  { pattern: /product\s+development\s+report/i, role: "PDR" },
  { pattern: /in[\s-]*process[\s-]*(?:control|spec)/i, role: "FP_INPROCESS" },
  { pattern: /smpc/i, role: "SMPC" },
  { pattern: /patient\s+information|pil/i, role: "PIL" },
  { pattern: /packing\s+material\s+spec/i, role: "PACKING_SPEC" },
  { pattern: /storage\s+condition/i, role: "STORAGE" },
  { pattern: /analytical\s+method\s+validation\s+of\s+api/i, role: "AMV_API" },
  { pattern: /literature\s+review/i, role: "LITERATURE_REVIEW" },
  { pattern: /compendium\s+monograph\s*[-–]?\s*api/i, role: "MONOGRAPH_API" },
  { pattern: /compendium\s+monograph\s*[-–]?\s*(?:fp|finished)/i, role: "MONOGRAPH_FP" },
  { pattern: /chemical\s+properties/i, role: "CHEM_PROPERTIES" },
  { pattern: /physi[oc]*chemical\s+characteristics?\s+of\s+excipients/i, role: "PHYS_CHEM_EXC" },
  { pattern: /physical.*chemical/i, role: "PHYS_CHEM" },
  { pattern: /organoleptic/i, role: "ORGANOLEPTIC" },
  { pattern: /product\s+release/i, role: "PRODUCT_RELEASE" },
  { pattern: /working\s+standard\s+msds/i, role: "WS_MSDS" },
  { pattern: /finished\s+product\s+msds/i, role: "MSDS_FP" },
  { pattern: /msds/i, role: "MSDS" },
  { pattern: /api\s+summary/i, role: "API_SUMMARY" },
  { pattern: /inn.*atq/i, role: "INN_ATQ" },
  { pattern: /coa\s+for\s+packing/i, role: "COA_PACKING" },
];

function detectRole(filename) {
  for (const entry of ROLE_MAP) {
    if (entry.pattern.test(filename)) return entry.role;
  }
  return "REFERENCE";
}

// ── DOCX / ZIP HELPERS ────────────────────────────────────
function findEOCD(buf) {
  for (let i = buf.length - 22; i >= 0; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) return i;
  }
  return -1;
}
function parseZip(buf) {
  const eocd = findEOCD(buf);
  if (eocd === -1) return null;
  const cdOff = buf.readUInt32LE(eocd + 16);
  const cnt = buf.readUInt16LE(eocd + 10);
  const entries = [];
  let p = cdOff;
  for (let i = 0; i < cnt; i++) {
    const cm = buf.readUInt16LE(p + 10);
    const cs = buf.readUInt32LE(p + 20);
    const nl = buf.readUInt16LE(p + 28);
    const el = buf.readUInt16LE(p + 30);
    const cl = buf.readUInt16LE(p + 32);
    const lo = buf.readUInt32LE(p + 42);
    const nm = buf.slice(p + 46, p + 46 + nl).toString("utf-8");
    entries.push({ name: nm, compMethod: cm, compSize: cs, localOffset: lo });
    p += 46 + nl + el + cl;
  }
  return { entries };
}
function extractEntry(buf, e) {
  const p = e.localOffset;
  const nl = buf.readUInt16LE(p + 26);
  const el = buf.readUInt16LE(p + 28);
  const d = buf.slice(p + 30 + nl + el, p + 30 + nl + el + e.compSize);
  return e.compMethod === 8 ? zlib.inflateRawSync(d) : d;
}
function decodeXml(s) {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

// ── PER-DOCUMENT IMAGE STATE ──────────────────────────────
// _imgCounter is global (unique imgId across all docs in one run).
// _imgAccum is reset per-DOCX (image buffers collected across all parts).
let _imgCounter = 0;
let _imgAccum = []; // { imgId, docId, paragraphIdx, path, mimeType, buf }

// Parse a _rels/*.rels XML blob → rId map (image entries only).
// Skips EMF/WMF — vector formats GPT-4 vision cannot interpret.
// NOTE: this is called once PER OWNING PART (document.xml, header1.xml, ...)
// because each part in a DOCX has its OWN independent rId namespace — the
// same rId string (e.g. "rId2") can point to a completely different target
// in header1.xml.rels than it does in document.xml.rels. Loading only
// document.xml.rels and using it for every part (the old behavior) silently
// failed to resolve any image blips living inside headers/footers.
function parseRels(relsXml) {
  const map = {};
  // Match both attribute orderings: Id before Type, or Type before Id
  const re = /<Relationship\b[^>]*>/g;
  let m;
  while ((m = re.exec(relsXml)) !== null) {
    const tag = m[0];
    if (!/\/image"/i.test(tag)) continue; // only image relationships
    const idM  = tag.match(/\bId="([^"]+)"/);
    const tgtM = tag.match(/\bTarget="([^"]+)"/);
    if (!idM || !tgtM) continue;
    const rId = idM[1];
    const target = tgtM[1]; // e.g. "media/image1.png"
    const fullPath = 'word/' + target.replace(/^\//, '');
    const ext = target.split('.').pop().toLowerCase();
    const mimeMap = { png:'image/png', jpg:'image/jpeg', jpeg:'image/jpeg', gif:'image/gif', tiff:'image/tiff', bmp:'image/bmp' };
    const mimeType = mimeMap[ext];
    if (mimeType) map[rId] = { path: fullPath, mimeType };
  }
  return map;
}


// ── OMML MATH PRE-PROCESSOR ─────────────────────────────────────────────────
// Word Equation Editor stores fractions as OMML: <m:f><m:num>…</m:num><m:den>…</m:den></m:f>
// These contain NO <w:t> elements, so they are silently dropped by extractTexts().
// This function converts them to plain w:r/w:t runs BEFORE XML parsing:
//   <m:f>  → (numerator)/(denominator)  e.g. "(A-B)/(C)"
//   <m:r>  → plain text run             e.g. "×", "100"
// Called once per XML entry, output fed into extractTexts() and extractTables().
function extractMathText(xml) {
  return [...xml.matchAll(/<m:t[^>]*>([^<]*)<\/m:t>/g)]
    .map((x) => x[1])
    .join("");
}
function normalizeMath(xml) {
  // Step 1: convert <m:f> fraction blocks → (num)/(den)
  xml = xml.replace(/<m:f\b[\s\S]*?<\/m:f>/g, (frac) => {
    const numM = frac.match(/<m:num\b[\s\S]*?<\/m:num>/);
    const denM = frac.match(/<m:den\b[\s\S]*?<\/m:den>/);
    const num = numM ? extractMathText(numM[0]) : "";
    const den = denM ? extractMathText(denM[0]) : "";
    if (!num && !den) return "";
    const text = den ? `(${num})/(${den})` : num;
    return `<w:r><w:t xml:space="preserve"> ${text} </w:t></w:r>`;
  });
  // Step 2: convert remaining math runs <m:r>…<m:t>text</m:t>…</m:r> → w:r runs
  xml = xml.replace(/<m:r\b[\s\S]*?<\/m:r>/g, (mr) => {
    const text = [...mr.matchAll(/<m:t[^>]*>([^<]*)<\/m:t>/g)]
      .map((x) => x[1])
      .join("");
    return text ? `<w:r><w:t xml:space="preserve">${text}</w:t></w:r>` : "";
  });
  return xml;
}


// ── v2 (27 Nov 2026): soft line breaks inside a paragraph ─────────────────────────────────────────────────
// A Word line break (<w:br/>, <w:br w:type="line"/>, <w:cr/>) carries no <w:t> text, so the old join glued the two lines together
// ("...along with a package insert.HDPE Jar (1x30)..." in report 14861, which then produced a false "run together" finding).
// The break is now read as one space (never a newline: one paragraph stays one line). Nothing else about the text changes.
function __runText(runXml, __useBr) {
  let out = "";
  const re = /<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:(?:br|cr)\b[^>]*\/>/g;
  let m;
  while ((m = re.exec(runXml)) !== null) {
    if (m[1] === undefined) {
      if (__useBr) out += "\u0001"; // a line break; it may sit in a run of its own, so it is resolved per paragraph by __fin()
    } else out += m[1];
  }
  return decodeXml(out);
}
// Finish a paragraph: every break (with the blanks around it) becomes ONE space; leading/trailing breaks vanish with the trim.
const __fin = (s) => s.replace(/[ \t]*\u0001[\u0001 \t]*/g, " ").trim();
const __BR = true;

function extractTexts(xml) {
  const texts = [];
  const re = /<w:p[ >][\s\S]*?<\/w:p>/g;
  let m;
  while ((m = re.exec(xml)) !== null) {
    const para = m[0];
    // Parse each run <w:r>...</w:r> to detect superscript/subscript
    const runs = [...para.matchAll(/<w:r[ >][\s\S]*?<\/w:r>/g)];
    let paraText = "";
    for (const run of runs) {
      const runXml = run[0];
      // Mark struck-through text with [STRUCK: ...] so AI has full context
      // Matches: <w:strike/>, <w:strike w:val="true"/>, <w:dstrike/>, non-self-closing variants
      // EXCLUDES: <w:strike w:val="false"/> and <w:strike w:val="0"/> — these are "strike OFF"
      const strikeTagMatch = runXml.match(
        /<w:(?:d)?strike(?:\s[^>]*)?(?:\/>|>[\s\S]*?<\/w:(?:d)?strike>)/,
      );
      const hasStrike =
        strikeTagMatch !== null &&
        !/w:val="(?:false|0)"/.test(strikeTagMatch[0]);
      const vertMatch = runXml.match(
        /<w:vertAlign\s+w:val="(superscript|subscript)"/,
      );
      let runText = __runText(runXml, __BR);
      if (vertMatch && runText) {
        if (vertMatch[1] === "superscript") runText = `<sup>${runText}</sup>`;
        else runText = `<sub>${runText}</sub>`;
      }
      if (hasStrike && runText) runText = `[STRUCK: ${runText}]`;
      paraText += runText;
    }
    const t = __fin(paraText);
    if (t.length > 1) {
      texts.push(t);
    } else if (!t && /<w:drawing[\s>]/.test(para)) {
      // Image-only paragraph — emit a ref token resolved later with rId
      const rm = para.match(/<a:blip\s[^>]*r:embed="([^"]+)"/);
      if (rm) texts.push(`[IMAGE_REF:${rm[1]}]`);
    }
  }
  return texts;
}

// ── TEXTBOX EXTRACTION: Extracts text from Word floating textboxes ──────────
// Handles both modern DrawingML (wps:txbx > w:txbxContent) and legacy VML
// (v:textbox > w:txbxContent). These are completely separate from body
// paragraphs and tables, and contain prose that would otherwise be invisible.
// Output: array of "PARAGRAPH: [full text]" strings.
function extractTextboxes(xml) {
  const results = [];
  // Match <w:txbxContent>...</w:txbxContent> (works for both DrawingML and VML)
  const re = /<w:txbxContent[>\s][\s\S]*?<\/w:txbxContent>/g;
  let m;
  while ((m = re.exec(xml)) !== null) {
    const texts = extractTexts(m[0]);
    for (const t of texts) {
      if (t.trim().length > 1) {
        results.push(`PARAGRAPH: ${t.trim()}`);
      }
    }
  }
  return results;
}

// ── TABLE EXTRACTION: Emits structured TABLE_ROW lines with full merge context ─
// Resolves <w:gridSpan> (horizontal span) and <w:vMerge> (vertical span) so the
// AI can reconstruct the exact visual layout of every table in the document.
//
// Output conventions:
//   TABLE_ROW: col1 = col2 | col3 | ...
//   TABLE_HEADER: text                 ← single full-width cell / section title
//   [×N] suffix                        ← cell spans N columns horizontally
//   [↑parentText]                      ← cell is a vertical-merge continuation;
//                                         parentText is what the merged cell said
//   BLANK                              ← cell exists but is empty
function extractTables(xml) {
  // Helper: extract all text from a single <w:tc> XML blob
  function cellContent(tcXml) {
    const cellParaRe = /<w:p[ >][\s\S]*?<\/w:p>/g;
    const cellParas = [];
    let pm;
    while ((pm = cellParaRe.exec(tcXml)) !== null) {
      const cellRunRe = /<w:r[ >][\s\S]*?<\/w:r>/g;
      let paraText = "";
      let runMatch;
      while ((runMatch = cellRunRe.exec(pm[0])) !== null) {
        const runXml = runMatch[0];
        const strikeTagMatch = runXml.match(
          /<w:(?:d)?strike(?:\s[^>]*)?(?:\/>|>[\s\S]*?<\/w:(?:d)?strike>)/,
        );
        const hasStrike =
          strikeTagMatch !== null &&
          !/w:val="(?:false|0)"/.test(strikeTagMatch[0]);
        const vertMatch = runXml.match(
          /<w:vertAlign\s+w:val="(superscript|subscript)"/,
        );
        let runText = __runText(runXml, __BR);
        if (vertMatch && runText) {
          runText =
            vertMatch[1] === "superscript"
              ? `<sup>${runText}</sup>`
              : `<sub>${runText}</sub>`;
        }
        if (hasStrike && runText) runText = `[STRUCK: ${runText}]`;
        paraText += runText;
      }
      paraText = __fin(paraText);
      if (paraText) {
        cellParas.push(paraText);
      } else if (/<w:drawing[\s>]|<w:pict[\s>]|<a:blip[\s>]/.test(pm[0])) {
        // This specific paragraph has no text but does contain an embedded
        // image (e.g. a "Structure:" field where the label and the image are
        // separate paragraphs within one larger multi-field table cell). The
        // whole-cell fallback below only fires when the ENTIRE cell has zero
        // text, so without this per-paragraph check, an image-only paragraph
        // sitting alongside other text-bearing paragraphs in the same cell
        // was being silently dropped -- never tokenized, never sent to
        // vision analysis. Emit the same [IMAGE_REF:rId] token format the
        // whole-cell fallback already uses, so it resolves identically
        // downstream, but positioned correctly in this cell's paragraph order.
        const rm = pm[0].match(/<a:blip\s[^>]*r:embed="([^"]+)"/);
        if (rm) cellParas.push(`[IMAGE_REF:${rm[1]}]`);
      }
    }

    // ── Nested table extraction ──────────────────────────────────────────
    // If this cell contains a <w:tbl> (nested table), extract its rows too.
    // Each nested row is appended as "col1 | col2 | ..." so the AI sees
    // fields like Batch No., Date of Initiation that are inside nested tables.
    const nestedTblRe = /<w:tbl[\s>][\s\S]*?<\/w:tbl>/g;
    let ntm;
    while ((ntm = nestedTblRe.exec(tcXml)) !== null) {
      const nestedTrRe = /<w:tr[\s>][\s\S]*?<\/w:tr>/g;
      let nrm;
      while ((nrm = nestedTrRe.exec(ntm[0])) !== null) {
        const nestedTcRe = /<w:tc[\s>][\s\S]*?<\/w:tc>/g;
        const nestedCells = [];
        let ncm;
        while ((ncm = nestedTcRe.exec(nrm[0])) !== null) {
          // Only extract <w:p> paragraphs from nested cells (no further nesting)
          const npRe = /<w:p[ >][\s\S]*?<\/w:p>/g;
          const nParas = [];
          let npm;
          while ((npm = npRe.exec(ncm[0])) !== null) {
            const nRunRe = /<w:r[ >][\s\S]*?<\/w:r>/g;
            let nParaText = "";
            let nrm2;
            while ((nrm2 = nRunRe.exec(npm[0])) !== null) {
              const nRunXml = nrm2[0];
              const nStrikeMatch = nRunXml.match(
                /<w:(?:d)?strike(?:\s[^>]*)?(?:\/>|>[\s\S]*?<\/w:(?:d)?strike>)/,
              );
              const nHasStrike =
                nStrikeMatch !== null &&
                !/w:val="(?:false|0)"/.test(nStrikeMatch[0]);
              let nRunText = __runText(nRunXml, __BR);
              if (nHasStrike && nRunText) nRunText = `[STRUCK: ${nRunText}]`;
              nParaText += nRunText;
            }
            nParaText = __fin(nParaText);
            if (nParaText) nParas.push(nParaText);
          }
          const cellText = nParas.join(" ").trim();
          if (cellText) nestedCells.push(cellText);
        }
        if (nestedCells.length > 0) {
          cellParas.push(nestedCells.join(" | "));
        }
      }
    }
    // ─────────────────────────────────────────────────────────────────────

    const joined = cellParas.join(" | ");
    if (!joined && /<w:drawing[\s>]|<w:pict[\s>]|<a:blip[\s>]/.test(tcXml)) {
      const rm = tcXml.match(/<a:blip\s[^>]*r:embed="([^"]+)"/);
      return rm ? `[IMAGE_REF:${rm[1]}]` : '[IMAGE]';
    }
    return joined;
  }

  // Helper: check if a cell uses Word's automatic paragraph numbering (w:numPr)
  // These cells are visually numbered by Word but contain no <w:t> text.
  function cellHasNumPr(tcXml) {
    return (
      /<w:numPr>/.test(tcXml) && /<w:numId\s+w:val="(?!0")[^"]*"/.test(tcXml)
    );
  }

  const rows = [];

  // ── Balanced-tag range finder ────────────────────────────────────────────
  // Returns [[start, end], ...] for every top-level instance of the tag.
  // Works correctly when the same tag is nested (e.g. <w:tbl> inside <w:tc>
  // inside another <w:tbl>): inner instances are counted but not recorded,
  // so only the outermost balanced pairs are returned.
  function findRanges(str, openRe, closeStr) {
    const ranges = [];
    // Escape < > / so closeStr can be used as a regex literal
    const ec = closeStr.replace(/[<>/]/g, "\\$&");
    const re = new RegExp(`(${openRe.source})|${ec}`, "g");
    let depth = 0,
      start = -1,
      m;
    while ((m = re.exec(str)) !== null) {
      if (m[1] !== undefined) {
        // opening tag
        if (depth === 0) start = m.index;
        depth++;
      } else {
        // closing tag
        if (depth > 0) depth--;
        if (depth === 0 && start !== -1) {
          ranges.push([start, m.index + m[0].length]);
          start = -1;
        }
      }
    }
    return ranges;
  }

  // Find all top-level <w:tbl> elements (nested tables are skipped at this level)
  for (const [tblS, tblE] of findRanges(xml, /<w:tbl[\s>]/, "</w:tbl>")) {
    const tblXml = xml.slice(tblS, tblE);
    const vmergeState = {};
    let col0IsSerialNo = false;
    let serialCounter = 0;

    // Find direct-child <w:tr> rows (rows inside nested <w:tbl> inside a <w:tc> are skipped)
    for (const [trS, trE] of findRanges(tblXml, /<w:tr[\s>]/, "</w:tr>")) {
      const rm0 = tblXml.slice(trS, trE);
      let gridCol = 0;
      const displayCells = [];
      const rawCells = [];

      // Find direct-child <w:tc> cells (cells inside nested table rows are skipped)
      for (const [tcS, tcE] of findRanges(rm0, /<w:tc[\s>]/, "</w:tc>")) {
        const cm0 = rm0.slice(tcS, tcE);

        const gsMatch = cm0.match(/<w:gridSpan\s+w:val="(\d+)"/);
        const colSpan = gsMatch ? parseInt(gsMatch[1], 10) : 1;
        const vmRestart = /<w:vMerge\s+w:val="restart"\s*\/>/.test(cm0);
        const vmCont =
          !vmRestart && /<w:vMerge(?:\s+w:val="[^"]*")?\s*\/>/.test(cm0);
        const text = cellContent(cm0);
        const hasNum = cellHasNumPr(cm0);

        rawCells.push({
          tcXml: cm0,
          gridCol,
          colSpan,
          vmRestart,
          vmCont,
          text,
          hasNum,
        });

        if (vmCont) {
          for (let c = 0; c < colSpan; c++) {
            const parent = vmergeState[gridCol + c] || "merged";
            displayCells.push(`[↑${parent}]`);
          }
        } else {
          const spanTag = colSpan > 1 ? `[×${colSpan}]` : "";
          const cellStr = (text || "BLANK") + spanTag;
          displayCells.push(cellStr);
          for (let c = 0; c < colSpan; c++) {
            if (vmRestart) {
              vmergeState[gridCol + c] = text || "BLANK";
            } else {
              delete vmergeState[gridCol + c];
            }
          }
        }

        gridCol += colSpan;
      }

      // ── S.No. auto-numbering recovery ──────────────────────────────
      if (displayCells.length >= 2) {
        const firstCellText = displayCells[0];
        if (
          /^S\.?\s*N[oO]\.?$|^Sr\.?\s*N[oO]\.?$/i.test(
            firstCellText.replace(/\[.*?\]/g, "").trim(),
          )
        ) {
          col0IsSerialNo = true;
          serialCounter = 0;
        } else if (col0IsSerialNo && firstCellText === "BLANK") {
          const col0Cell = rawCells.find((c) => c.gridCol === 0 && !c.vmCont);
          if (col0Cell && col0Cell.hasNum) {
            serialCounter++;
            displayCells[0] = `${serialCounter}.`;
          }
        } else if (
          col0IsSerialNo &&
          firstCellText !== "BLANK" &&
          !/^\[/.test(firstCellText)
        ) {
          col0IsSerialNo = false;
        }
      }
      // ───────────────────────────────────────────────────────────────

      if (displayCells.length === 0) continue;
      if (displayCells.length === 1) {
        const cellTxt = displayCells[0];
        // Long single-cell rows are prose/narrative, not table headers
        const isProse =
          cellTxt.length > 60 &&
          /\s{2,}|[.!?]\s|\w{4,}\s+\w{4,}\s+\w{4,}/.test(cellTxt);
        rows.push(
          isProse ? `PARAGRAPH: ${cellTxt}` : `TABLE_HEADER: ${cellTxt}`,
        );
      } else if (displayCells.length === 2) {
        rows.push(`TABLE_ROW: ${displayCells[0]} = ${displayCells[1]}`);
      } else {
        rows.push(
          `TABLE_ROW: ${displayCells[0]} = ${displayCells.slice(1).join(" | ")}`,
        );
      }
    }
  }
  return rows;
}

// ── PDF EXTRACTION VIA RENDER API ─────────────────────────
const PDF_API_URL = "https://YOUR-RENDER-SERVICE/extract-gpmi";

async function extractPdfViaApi(buf, fileName, helpers) {
  // Manual multipart/form-data — no external deps needed
  const boundary = "----n8nBoundary" + Date.now().toString(36);
  const header = Buffer.from(
    `--${boundary}\r\n` +
      `Content-Disposition: form-data; name="file"; filename="${fileName}"\r\n` +
      `Content-Type: application/pdf\r\n\r\n`,
  );
  const footer = Buffer.from(`\r\n--${boundary}--\r\n`);
  const body = Buffer.concat([header, buf, footer]);

  const response = await helpers.httpRequest({
    method: "POST",
    url: PDF_API_URL,
    body,
    headers: {
      "Content-Type": `multipart/form-data; boundary=${boundary}`,
    },
    timeout: 120000,
  });
  return typeof response === "string" ? JSON.parse(response) : response;
}

// ── FILE TYPE DETECTION ───────────────────────────────────
function getFileType(fileName, mimeType) {
  const fn = (fileName || "").toLowerCase();
  const mt = (mimeType || "").toLowerCase();
  if (fn.endsWith(".docx") || mt.includes("wordprocessingml")) return "docx";
  if (fn.endsWith(".pdf") || mt.includes("pdf")) return "pdf";
  return "unknown";
}

// ── MAIN: EXTRACT DOCX + PASS PDF BINARY THROUGH ────────
const item = $input.first();
const binary = item.binary || {};
const allKeys = Object.keys(binary);

if (allKeys.length === 0) throw new Error("No files uploaded.");

const primaryKeys = allKeys.filter((k) => k.startsWith("primary_document"));
const refKeys = allKeys.filter((k) => k.startsWith("reference_documents"));

if (primaryKeys.length === 0) throw new Error("No primary document uploaded.");
if (refKeys.length === 0) throw new Error("No reference documents uploaded.");

const docs = [];
let docId = 1;
const pdfItems = []; // separate output items for PDF files

for (const binKey of [...primaryKeys, ...refKeys]) {
  const fileName = binary[binKey]?.fileName || binKey;
  const mimeType = binary[binKey]?.mimeType || "";
  const isPrimary = binKey.startsWith("primary_document");
  const fileType = getFileType(fileName, mimeType);

  if (fileType === "pdf") {
    // ── PDF: don't load buffer, just record metadata ──
    const pdfDocId = docId++;
    docs.push({
      docId: pdfDocId,
      role: detectRole(fileName),
      fileName: fileName.replace(/\.pdf$/i, ""),
      paragraphCount: 0,
      text: "",
      isPrimary,
      fileType: "pdf",
      pending: true,
    });
    pdfItems.push({
      json: {
        _type: "pdf_extract",
        docId: pdfDocId,
        binKey,
        fileName,
        role: detectRole(fileName),
        isPrimary,
        _allDocs: docs, // carry full docs array for Merge Results
      },
      binary: { file: binary[binKey] },
    });
  } else {
    // ── DOCX: extract locally ──
    try {
      const buf = await this.helpers.getBinaryDataBuffer(0, binKey);
      const zip = parseZip(buf);
      if (!zip) throw new Error("Cannot parse DOCX ZIP structure");

      // ── Build a rId map PER OWNING PART (document.xml, header1.xml, ...) ──
      // Each XML part in a DOCX has its own independent relationships file
      // (word/_rels/<partname>.rels). The same rId string can point to a
      // completely different target depending on which part it's used in —
      // e.g. "rId2" inside header1.xml resolves via header1.xml.rels, NOT
      // via document.xml.rels. Loading only one global map (the old
      // behavior) silently failed to resolve any image blips living inside
      // headers/footers, which is exactly where approval-block signature
      // images commonly live in these templates.
      const partRIdMaps = {}; // 'word/document.xml' -> {rId: {path, mimeType}}, etc.
      for (const relEntry of zip.entries) {
        const relM = relEntry.name.match(/^word\/_rels\/(.+)\.rels$/);
        if (relM) {
          const ownerPart = "word/" + relM[1]; // e.g. 'word/document.xml'
          partRIdMaps[ownerPart] = parseRels(
            extractEntry(buf, relEntry).toString("utf-8"),
          );
        }
      }

      const xmlEntries = zip.entries
        .filter((e) =>
          /^word\/(document|header\d*|footer\d*)\.xml$/.test(e.name),
        )
        .sort((a, b) =>
          a.name === "word/document.xml"
            ? -1
            : b.name === "word/document.xml"
              ? 1
              : a.name.localeCompare(b.name),
        );

      const allTexts = [];
      const thisDocId = docId;

      for (const entry of xmlEntries) {
        const rawXml = extractEntry(buf, entry).toString("utf-8");
        const xml = normalizeMath(rawXml); // convert OMML fractions → w:t text
        // Extract text from Word textboxes (w:txbxContent — section prose lives here)
        const txbxTexts = extractTextboxes(xml);
        // Extract paragraphs from non-table body content using balanced-tag
        // ranges. The old lazy regex ([\s\S]*?) broke with nested tables —
        // it would mismatch open/close tags and swallow body paragraphs.
        // findRanges() correctly tracks nesting depth.
        const tblOpenRe = /<w:tbl[\s>]/;
        const tblRanges = (function () {
          const ranges = [];
          const ec = "</w:tbl>".replace(/[<>/]/g, "\\$&");
          const re = new RegExp(`(${tblOpenRe.source})|${ec}`, "g");
          let depth = 0,
            start = -1,
            m;
          while ((m = re.exec(xml)) !== null) {
            if (m[1] !== undefined) {
              if (depth === 0) start = m.index;
              depth++;
            } else {
              if (depth > 0) depth--;
              if (depth === 0 && start !== -1) {
                ranges.push([start, m.index + m[0].length]);
                start = -1;
              }
            }
          }
          return ranges;
        })();
        // Emit tables and body paragraphs in DOCUMENT ORDER (position in XML).
        // Previously: all tables first, then all paragraphs at the end.
        // Now: walk each segment between tables → emit body paragraphs there,
        //      then emit that table's rows, keeping the Word visual order intact.
        const ordered = [];
        let docCursor = 0;
        for (const [s, e] of tblRanges) {
          // Body paragraphs BEFORE this table
          const seg = xml.slice(docCursor, s);
          extractTexts(seg).forEach((t) => ordered.push(`PARAGRAPH: ${t}`));
          // This table's rows (pass only the table slice so extractTables
          // finds exactly one top-level <w:tbl> and nothing outside it)
          extractTables(xml.slice(s, e)).forEach((r) => ordered.push(r));
          docCursor = e;
        }
        // Body paragraphs after the last table (e.g. appendix prose)
        extractTexts(xml.slice(docCursor)).forEach((t) =>
          ordered.push(`PARAGRAPH: ${t}`),
        );
        // Floating textboxes have no reliable XML position — append at end
        ordered.push(...txbxTexts);

        // ── Resolve THIS part's own [IMAGE_REF:rId] tokens using ITS OWN
        // rId map, right here — before moving to the next XML part. Every
        // ref on a line is resolved independently (global regex), so a
        // line with multiple images (e.g. an approval-block row with 4
        // signature cells) never has later refs blocked by an earlier
        // unresolved one.
        const thisPartRIdMap = partRIdMaps[entry.name] || {};
        const baseIdx = allTexts.length;
        const resolvedOrdered = ordered.map((raw, localIdx) => {
          return raw.replace(/\[IMAGE_REF:([^\]]+)\]/g, (full, rId) => {
            const info = thisPartRIdMap[rId];
            if (info) {
              const imgId = ++_imgCounter;
              _imgAccum.push({
                imgId,
                docId: thisDocId,
                paragraphIdx: baseIdx + localIdx,
                path: info.path,
                mimeType: info.mimeType,
                buf: null,
              });
              return `[IMAGE:imgId=${imgId}]`;
            }
            return full; // leave unresolved refs as literal text — never blocks sibling refs on the same line
          });
        });

        allTexts.push(...resolvedOrdered);
      }

      // Add the final index prefix (e.g. "[0] ", "[1] ") now that all
      // parts (document.xml, header*.xml, footer*.xml) have contributed
      // and had their images resolved.
      const resolvedLines = allTexts.map((raw, i) => `[${i}] ${raw}`);

      // Extract image buffers from ZIP (for every image recorded for this doc)
      for (const imgRef of _imgAccum.filter(r => r.docId === thisDocId && !r.buf)) {
        const entry = zip.entries.find(e => e.name === imgRef.path);
        if (entry) imgRef.buf = extractEntry(buf, entry);
      }

      docs.push({
        docId: docId++,
        role: detectRole(fileName),
        fileName: fileName.replace(/\.docx$/i, ""),
        paragraphCount: allTexts.length,
        text: resolvedLines.join("\n"),
        isPrimary,
        fileType: "docx",
      });
    } catch (err) {
      docs.push({
        docId: docId++,
        role: "ERROR",
        fileName,
        paragraphCount: 0,
        text: `ERROR: ${err.message}`,
        error: true,
        isPrimary,
        fileType: "docx",
      });
    }
  }
}

// ── OUTPUT: Item 0 = DOCX results, Items 1+ = PDF files, Items N+ = DOCX images ──
const mainItem = {
  json: {
    _type: "docx_results",
    docs,
    docCount: docs.length,
    pdfCount: pdfItems.length,
    imageCount: _imgAccum.filter(r => r.buf).length,
  },
};

// Build one n8n item per extracted image (for the Analyze Image node)
const imageItems = _imgAccum
  .filter(r => r.buf)
  .map(r => ({
    json: {
      _type: 'docx_image',
      imgId: r.imgId,
      docId: r.docId,
      paragraphIdx: r.paragraphIdx,
      mimeType: r.mimeType,
      fileName: r.path.split('/').pop(),
    },
    binary: {
      image: {
        data: r.buf.toString('base64'),
        mimeType: r.mimeType,
        fileName: r.path.split('/').pop(),
        fileExtension: r.path.split('.').pop(),
      },
    },
  }));

return [mainItem, ...pdfItems, ...imageItems];
