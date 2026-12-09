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
// HELPERS
// ---------------------------------------------------------------------------
function esc(v) {
  if (v === null || v === undefined || v === '') return '';
  return String(v)
    .replace(/&/g, '&')
    .replace(/</g, '<')
    .replace(/>/g, '>')
    .replace(/"/g, '"');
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

const { display: reportGeneratedAt, dateOnly } = getISTTimestamp();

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
  // Fixed program-level title; report_title carries the per-run subtitle
  // (e.g. "GPMI — Literature Review Review — Pass: E").
  const subtitle = get(data, 'report_title', '');
  return `
    <div class="report-header">
      <h1>GPMI PHARMACEUTICAL DOSSIER COMPLIANCE REPORT</h1>
      ${subtitle ? `<div class="report-subtitle">${esc(subtitle)}</div>` : ''}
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
function buildDocumentsAnalyzed() {
  const docs = getArray(data, 'documents_analyzed');
  const headers = ['Doc ID', 'Document Name', 'Role', 'Index Reference', 'Filename', 'Paragraphs'];
  const bodyRows = docs.length
    ? docs
        .map(
          (d) => `
      <tr>
        <td>${cell(d.doc_id)}</td>
        <td>${cell(d.document_name)}</td>
        <td>${cell(d.role)}</td>
        <td>${cell(d.index_reference)}</td>
        <td>${cell(d.filename)}</td>
        <td>${cell(d.paragraphs)}</td>
      </tr>`
        )
        .join('')
    : emptyRow(headers.length);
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
  if (c.public_source) {
    rows.push(fieldRow('Public Source', `<a href="${esc(c.public_source)}" target="_blank" rel="noopener" class="src-link">${esc(c.public_source)}</a>`));
  }
  if (c.public_data) rows.push(fieldRow('Public Data', cell(c.public_data)));
  if (c.reason) rows.push(fieldRow('Reason', cell(c.reason)));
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
        <td>${cell(a.working)}</td>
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
        <td>${cell(m.public_data)}</td>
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
        <td>${cell(r.reason)}</td>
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
        <td>${cell(t.reason)}</td>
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
      <ul class="remarks-list">
        ${remarks.map((r) => `<li>${esc(r)}</li>`).join('')}
      </ul>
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
  html, body {
    width: 180mm; margin: 0 auto; padding: 0;
  }
  .page-wrap { width: 100%; max-width: 180mm; margin: 0 auto; padding: 0 0 40px 0; }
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
const pageTitle = get(data, 'report_title', 'GPMI Pharmaceutical Dossier Compliance Report');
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
const apiNameForFile = get(data, 'product_details.api_name', 'report').toString().replace(/[^a-z0-9]+/gi, '_');
const docTypeForFile = (get(data, 'main_file_name', '') || get(data, 'report_title', '') || 'Report').toString().replace(/[^a-z0-9]+/gi, '_');
// FIX: reuse the same IST `dateOnly` already computed for the report body's
// EXECUTION DATE/TIME field, instead of a separate new Date() call in UTC —
// previously these two could disagree by one calendar day near IST midnight.
const fileName = `GPMI_${docTypeForFile}_${apiNameForFile}_${dateOnly}.pdf`;
return [
  {
    json: {
      ...data,          // preserve every original field for any downstream node
      html,
      formatted_report: html,   // <-- required: "Prepare PDF" / "Generate PDF1" read this key
      pdf_filename: fileName,
      images_found_count: discoveredImages.length, // useful for debugging upstream image attachment
    },
  },
];