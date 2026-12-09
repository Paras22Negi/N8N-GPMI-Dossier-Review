// n8n Code node: "Get GP Record (MCP) - Retry"
// Error output of "Get GP Record (MCP)". Restore the original input and count the attempt.
// Once it has failed 3 retries it flags __give_up and the IF after this node sends it to Stop and Error.
const MAX_RETRIES = 3;
const NODE = "Get GP Record (MCP)";
const PARENTS = ["Normalize Incoming Payload"];
let src = null;
for (const nm of PARENTS) { try { const a = $(nm).all(); if (a && a.length) { src = a; break; } } catch (e) {} }
const out = [];
$input.all().forEach((it, idx) => {
  let j = { ...it.json };
  const err = (j.error && (j.error.message || (typeof j.error === 'string' ? j.error : JSON.stringify(j.error)))) || 'unknown error';
  delete j.error;
  if (Object.keys(j).filter(k => k !== '__retry').length === 0 && src) j = { ...(src[idx] || src[0]).json };
  const attempt = (Number(j.__retry) || 0) + 1;
  const staleWebhookReference = /Node [\x27\x22]Webhook[\x27\x22] hasn\x27t been executed/.test(err);
  if (attempt > MAX_RETRIES || staleWebhookReference) {
    out.push({ json: { __give_up: true, __error: 'Node "' + NODE + '" (staleWebhookReference ? 'uses a stale Webhook node reference (configuration failure; not retriable)' : 'still failing after ' + MAX_RETRIES + ' retries (30 s apart)') + ': ' + err + ' | input: ' + JSON.stringify(j).slice(0, 300) }, pairedItem: { item: idx } });
    return;
  }
  j.__retry = attempt;
  j.__give_up = false;
  out.push({ json: j, pairedItem: { item: idx } });
});
return out;

