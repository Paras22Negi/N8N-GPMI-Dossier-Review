// n8n Code node: "Execute Blueprint Transition (MCP) - Retry"
// Retry only after the wait branch fetches the live Blueprint and decides again.
const ctx = $('Compute Review Outcome').first().json;
const error = $input.first()?.json?.error;
const reason = typeof error === 'string' ? error : error?.message || 'unknown transition error';
const attempt = $runIndex + 1;
const exhausted = attempt > 3 || /\b2930\b/.test(reason);
console.log('[Blueprint transition] GPDL=' + ctx.record_id + ' failure=' + attempt
  + ' recheck=' + (exhausted ? 'verify' : 'refresh route') + ' | ' + reason.slice(0, 500));
return [{ json: {
  __give_up: exhausted,
  __try_reject_fallback: ctx.action === 'REJECT' && Number(ctx.failed_count) > 0
} }];
