// n8n Code node: "Update Error Count (MCP) - Retry"
// Error output of "Update Error Count (MCP)". Restore the original input and count the attempt.
// Once it has failed 3 retries it flags __give_up and the IF after this node sends it to Stop and Error.
const MAX_RETRIES = 3;
const NODE = "Update Error Count (MCP)";
const PARENTS = ["Compute Review Outcome"];
let src = null;
for (const nm of PARENTS) { try { const a = $(nm).all(); if (a && a.length) { src = a; break; } } catch (e) {} }
const out = [];
$input.all().forEach((it, idx) => {
  let j = { ...it.json };
  const err = (j.error && (j.error.message || (typeof j.error === 'string' ? j.error : JSON.stringify(j.error)))) || 'unknown error';
  delete j.error;
  if (Object.keys(j).filter(k => k !== '__retry').length === 0 && src) j = { ...(src[idx] || src[0]).json };
  const attempt = (Number(j.__retry) || 0) + 1;
  if (attempt > MAX_RETRIES) {
    out.push({ json: { __give_up: true, __error: 'Node "' + NODE + '" still failing after ' + MAX_RETRIES + ' retries (30 s apart): ' + err + ' | input: ' + JSON.stringify(j).slice(0, 300) }, pairedItem: { item: idx } });
    return;
  }
  j.__retry = attempt;
  j.__give_up = false;
  out.push({ json: j, pairedItem: { item: idx } });
});
return out;

