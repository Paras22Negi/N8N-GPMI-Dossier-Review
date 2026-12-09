// n8n Code node: "Parse & Merge (generic)"
// ── CHANNEL SEPARATION ────────────────────────────────
// Same contract as Split (generic): the data-table code body sees only
// the pipeline data on $input. Config is read here and never passed in.

// ── DEFENSIVE DECODE ─────────────────────────────────
// See Split (generic) for why: code pasted into the data table can
// arrive HTML-entity-encoded from a rich-text paste. parserMergeCode
// never legitimately needs literal HTML entities, so decode unconditionally.
function decodeHtmlEntities(str) {
  if (typeof str !== 'string') return str;
  return str
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#0*39;|&apos;/g, "'")
    .replace(/&amp;/g, '&'); // must run last
}

const codeStr = decodeHtmlEntities($('Get type config').first().json.parserMergeCode);

// ── RE-ATTACH GROUND-TRUTH docRoles ──────────────────────────────
// AI Review Agent (generic)'s own output on a SUCCESSFUL call is just
// { output: "..." } — it never carries docRoles (or any other input field)
// forward, since the LangChain agent node replaces the whole item json with
// its own single output field. Every per-docType parserMergeCode expects
// item.json.docRoles to be the real document manifest (used to sanitize the
// AI's citations against documents that were actually supplied — "AI cannot
// invent documents"), so without this, docRoles is always [] at this node
// and every merged report fires the "no usable document manifest reached
// this node" warning, regardless of docType. Re-attach it here from
// Split (generic)'s own output — identical across every chunk of the same
// document, so .first() is safe and correct — before handing off to the
// per-docType code.
let groundTruthDocRoles;
try {
  groundTruthDocRoles = $('Split (generic)').first().json.docRoles;
} catch (e) {
  groundTruthDocRoles = undefined;
}
const hasGroundTruth = Array.isArray(groundTruthDocRoles) && groundTruthDocRoles.length > 0;

const dataItems = $input.all().map(it => ({
  json: (hasGroundTruth && !(Array.isArray(it.json?.docRoles) && it.json.docRoles.length))
    ? { ...it.json, docRoles: groundTruthDocRoles }
    : it.json,
}));

if (!codeStr || codeStr.trim() === '') return dataItems;

const shim = {
  all:   () => dataItems,
  first: () => dataItems[0],
  last:  () => dataItems[dataItems.length - 1],
  item:  dataItems[0],
};

try {
  const fn = new Function('$input', codeStr);
  const result = fn(shim);
  if (Array.isArray(result)) return result;
  if (result && typeof result === 'object' && 'json' in result) return [result];
  return [{ json: result }];
} catch (e) {
  return [{ json: { _parseMergeError: e.message } }];
}
