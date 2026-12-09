// n8n Code node: "Check Empty AI Output (Fallback)"
// A JSON-object answer that STOPS BEFORE ITS CLOSING BRACE was cut off mid-stream. Checked by scanning the braces
// (string/escape aware), so a complete object followed by trailing prose is NOT flagged. A cut-off answer is re-run
// like a blank one (same as the primary agent's check).
function jsonObjectIncomplete(text) {
  const s = text.indexOf('{');
  if (s === -1) return false;
  let depth = 0, inStr = false, esc = false;
  for (let i = s; i < text.length; i++) {
    const ch = text[i];
    if (inStr) { if (esc) esc = false; else if (ch === '\\') esc = true; else if (ch === '"') inStr = false; continue; }
    if (ch === '"') { inStr = true; continue; }
    if (ch === '{') depth++;
    else if (ch === '}') { depth--; if (depth === 0) return false; }
  }
  return true;
}

// All docTypes: a COMPLETE answer that lists planned check ids (completeness.planned_ids) but did not emit some of them leaves
// those checks unaudited (listed later as *_MISSING). Such an answer is re-run like a cut-off one, except on the last attempt
// (prevCount >= 2), when it is accepted and the parser lists the gaps as INCONCLUSIVE *_MISSING. Answers with no planned_ids
// (or whose checks carry no id) are never flagged.
function missingPlannedIds(text) {
  try {
    let t = text.trim();
    if (/^```(?:json)?\s*/i.test(t)) t = t.replace(/^```(?:json)?\s*/i, '').replace(/\s*```\s*$/, '');
    const o = JSON.parse(t);
    const planned = (o && o.completeness && Array.isArray(o.completeness.planned_ids)) ? o.completeness.planned_ids.map(String) : [];
    if (!planned.length) return [];
    const have = new Set();
    Object.values(o).forEach((v) => { if (Array.isArray(v)) v.forEach((c) => { if (c && typeof c === 'object') { const k = c.id !== undefined ? c.id : c.check_id; if (k !== undefined) have.add(String(k)); } }); });
    if (!have.size) return [];
    return planned.filter((id) => !have.has(id));
  } catch (e) { return []; }
}

const item = $input.first();
const output = (item.json && typeof item.json.output === 'string') ? item.json.output : '';
const isBlank = !output.trim();
const isProseOnly = !isBlank && !/^\s*(?:```(?:json)?\s*)?[{\[]/.test(output) && (output.match(/"[A-Za-z_][A-Za-z0-9_]*"\s*:/g) || []).length < 5;
const isCutOff = !isBlank && !isProseOnly && jsonObjectIncomplete(output);
const missingIds = (!isBlank && !isCutOff) ? missingPlannedIds(output) : [];

if (!isBlank && !isCutOff && !missingIds.length) {
  return [{ json: item.json }];
}

// Blank, cut-off or incomplete output detected. The agent's SUCCESS path replaces the whole item json with just
// { output }, so userMessage / docRoles / _batch / _outerRetryCount are all gone and must be re-attached.
//
// CURRENT CHUNK: the chunk now being processed is the last item Loop Over Items (generic) emitted on its
// "loop" output (index 1). Split (generic).first() would always be chunk 1 -- a retry of chunk 3 would
// resend chunk 1's prompt -- so it is only the last-resort fallback.
let cur;
try {
  cur = $('Loop Over Items (generic)').last(1).json;
} catch (e) {
  cur = undefined;
}
if (!cur || !cur.userMessage) {
  try {
    cur = $('Split (generic)').first().json;
  } catch (e) {
    cur = {};
  }
}


// Keep the chunk's attached images (if any) so a retry / the qwen fallback still receives them.
let curBinary;
try {
  curBinary = $('Loop Over Items (generic)').last(1).binary;
} catch (e) {
  curBinary = undefined;
}

// RETRY COUNT: carry forward the count already accumulated for THIS chunk, otherwise this re-attach resets
// it to 0 and a blank/error loop never reaches the limit in Check Outer Retry Limit. Track Outer Retry
// Count's most recent output belongs to this chunk only if its _batch.batchNumber matches.
let prevCount = 0;
try {
  const t = $('Track Outer Retry Count').last().json;
  // Identify the chunk by ITS OWN labels: _batch (batchNumber, chunkIndex, part...), _chunk_label, or the start of its prompt. Using batchNumber alone made every
  // chunk of file types that label chunks by chunkIndex look identical, so the failure count of one chunk leaked into the next chunks.
  const keyOf = (j) => JSON.stringify([j && j._batch ? j._batch : null, j && j._chunk_label ? j._chunk_label : null, j && typeof j.userMessage === 'string' ? j.userMessage.length + ':' + j.userMessage.slice(0, 120) : null]);
  if (t && keyOf(t) === keyOf(cur)) prevCount = t._outerRetryCount || 0;
} catch (e) {
  prevCount = 0;
}

if (missingIds.length && prevCount >= 2) {
  return [{ json: item.json }]; // last attempt: accept; the parser lists the gaps as INCONCLUSIVE *_MISSING
}

// LAST ATTEMPT (Check Outer Retry Limit allows 5 attempts, so the 5th has prevCount 4): a CUT-OFF answer is salvaged by the parser
// (report marked PARTIAL) instead of stopping the whole run with no report. A BLANK answer is never accepted here: it carries
// nothing to salvage and still goes to the retry/stop path like any other error.
if (isCutOff && prevCount >= 4) {
  return [{ json: item.json }];
}

const out = {
  json: {
    ...cur,
    _outerRetryCount: prevCount,
    error: missingIds.length ? ('AI Review Agent (fallback-qwen) returned a complete answer that did not emit these planned checks: ' + missingIds.join(', ') + ' -- the chunk is re-run.') : isCutOff ? 'AI Review Agent (fallback-qwen) [qwen] returned an answer cut off before its closing brace (after the primary agent was also blank/cut off) -- the chunk is re-run.' : 'Both AI Review Agent (generic) [deepseek] and AI Review Agent (fallback-qwen) [qwen] returned a blank/empty output (0 completion tokens) for this chunk -- silent empty generation from both chat-model providers, not a thrown API error.',
    _blankAiOutput: true,
  }
};
if (curBinary && Object.keys(curBinary).length) out.binary = curBinary;
return [out];

