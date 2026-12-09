// n8n Code node: "Track Outer Retry Count"
// $prevNode.name = the node that sent this item here, i.e. which step just failed.
const src = (typeof $prevNode !== 'undefined' && $prevNode && $prevNode.name) ? $prevNode.name : 'unknown';
const label =
  src === 'AI Review Agent (generic)' ? 'primary agent (deepseek) threw an error'
  : src === 'AI Review Agent (fallback-qwen)' ? 'fallback agent (qwen) threw an error'
  : src === 'Blank AI Output? (Fallback)' ? 'both agents (deepseek and qwen) returned a blank output'
  : src;

// Error outputs drop binary data: re-attach the current chunk's images (if any) so the retry keeps them.
let loopBinary;
try {
  loopBinary = $('Loop Over Items (generic)').last(1).binary;
} catch (e) {
  loopBinary = undefined;
}

return $input.all().map((item) => {
  const count = (item.json._outerRetryCount || 0) + 1;
  const out = { json: { ...item.json, _outerRetryCount: count, _lastFailedStep: label } };
  const bin = (item.binary && Object.keys(item.binary).length) ? item.binary : loopBinary;
  if (bin && Object.keys(bin).length) out.binary = bin;
  return out;
});

