// n8n Code node: "Check Empty AI Output"
// A v10 (METHOD_ANALYSIS_FP) answer must be ONE complete JSON object. A response cut off mid-JSON (interrupted
// stream) cannot be repaired and the section would silently stay unaudited, so it is treated like a blank output:
// the existing fallback/retry path re-runs the chunk. Only v10 answers are checked (they contain "review_context");
// every other docType keeps its existing behaviour. The same safe syntax repairs as the parser are tried first.

// A complete v10 answer carries the required check arrays. A valid-JSON answer written in some other shape
// (e.g. procedure_checks / acceptance_checks instead of document_id_checks / table_structure_checks ...) would
// leave its whole section unaudited, so it is re-run like a cut-off answer.
function v10Shape(o) {
  return !!o && typeof o === 'object' && Array.isArray(o.document_id_checks) && Array.isArray(o.table_structure_checks) && Array.isArray(o.coverage_checks);
}

function v10Unparsable(text) {
  if (!/"review_context"/.test(text)) return false;
  let t = text.trim();
  if (/^```(?:json)?\s*/i.test(t)) t = t.replace(/^```(?:json)?\s*/i, '').replace(/\s*```\s*$/, '');
  else if (t[0] !== '{') { const a = t.indexOf('{'), b = t.lastIndexOf('}'); if (a !== -1 && b > a) t = t.slice(a, b + 1); }
  try { return !v10Shape(JSON.parse(t)); } catch (e1) {}
  let r = t.replace(/\\'/g, "'");
  r = r.replace(/("public_(?:data|source)"\s*:\s*"(?:[^"\\]|\\.)*")\s*\}\s*,\s*("reason"\s*:)/g, '$1,$2');
  r = r.replace(/("(?:quote|reason|check_point|working|issue|error_value|correct_value|impact)"\s*:\s*")([\s\S]*?)("\s*[,}])/g, (m, a, body, z) => a + body.replace(/(?<!\\)"/g, '\\"') + z);
  try { return !v10Shape(JSON.parse(r)); } catch (e2) { return true; }
}

// A JSON-object answer that STOPS BEFORE ITS CLOSING BRACE was cut off mid-stream (WS_MSDS execution 124324: the answer ended
// mid-string after ~10K tokens although 32K were allowed). Checked by scanning the braces (string/escape aware), so a complete
// object followed by trailing prose is NOT flagged. A cut-off answer is re-run like a blank one.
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
// An answer with no JSON at all: the model wrote only reasoning / prose (seen on FP_RELEASE execution 116820, call 1:
// ~11K characters of "Hmm, let me reconsider ..." and no report). A real report always contains many "key": pairs.
const isProseOnly = !isBlank && !/^\s*(?:```(?:json)?\s*)?[{\[]/.test(output) && (output.match(/"[A-Za-z_][A-Za-z0-9_]*"\s*:/g) || []).length < 5;
const isCutOff = !isBlank && !isProseOnly && jsonObjectIncomplete(output);
const isUnparsableV10 = !isBlank && (v10Unparsable(output) || isProseOnly || isCutOff);
const missingIds = (!isBlank && !isUnparsableV10) ? missingPlannedIds(output) : [];

if (!isBlank && !isUnparsableV10 && !missingIds.length) {
  return [{ json: item.json }];
}

// Blank output detected: the model produced 0 completion tokens from a valid prompt (a silent empty
// generation, not a thrown API error). The agent's SUCCESS path replaces the whole item json with just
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

const out = {
  json: {
    ...cur,
    _outerRetryCount: prevCount,
    error: missingIds.length ? ('AI Review Agent (generic) returned a complete answer that did not emit these planned checks: ' + missingIds.join(', ') + ' -- the chunk is re-run.') : isUnparsableV10 ? 'AI Review Agent (generic) returned an answer that is cut off before its closing brace, not valid JSON, has no JSON report at all (prose/reasoning only), or is not in the required check-array shape -- the chunk is re-run.' : 'AI Review Agent (generic) returned a blank/empty output (0 completion tokens from a valid prompt) -- silent empty generation from the chat-model provider, not a thrown API error.',
    _blankAiOutput: true,
  }
};
if (curBinary && Object.keys(curBinary).length) out.binary = curBinary;
return [out];

