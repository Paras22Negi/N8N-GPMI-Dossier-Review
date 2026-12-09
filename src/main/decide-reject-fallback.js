// n8n Code node: "Decide Reject Fallback"
// GPMI | exact-stage reject fallback v2 — 2026-11-07
// Re-read live blueprint stage after a failed transition, then use ONLY the available transition for that stage.
const ctx = $('Compute Review Outcome').first().json;
if (!Number.isFinite(Number(ctx.failed_count)) || Number(ctx.failed_count) <= 0 || ctx.action !== 'REJECT') {
  throw new Error('Reject fallback forbidden: error count must be > 0 and action REJECT');
}
const j = $input.first()?.json || {};
const info = (j.structuredContent || j).data?.blueprint_info ||
  j.content?.[0]?.text?.data?.blueprint_info;
if (!info || !info.current_stage || !Array.isArray(info.transitions)) {
  throw new Error('Reject fallback stage lookup unavailable: ' + JSON.stringify(j).slice(0,500));
}
const stage = String(info.current_stage).trim();
const links = info.transitions.map(t => String(t.link_name || '').trim()).filter(Boolean);
if (stage === 'Reject') {
  console.log('[Reject fallback] GPDL=' + ctx.record_id + ' already Reject — skip');
  return [{json:{record_id:ctx.record_id,decision:'SKIP',stage,
    target_stage:'Reject',failed_count:Number(ctx.failed_count)}}];
}
const rejectByStage = {
  'Awaiting AI': 'Reject1',
  'Pending Review': 'Reject3',
  'Pending Approval': 'Reject',
};
const transition = rejectByStage[stage];
if (!transition || !links.includes(transition)) {
  throw new Error('Reject fallback unavailable: GPDL=' + ctx.record_id +
    ' stage=' + stage + ' required=' + String(transition || '[none]') +
    ' available=' + JSON.stringify(links));
}
console.log('[Reject fallback] GPDL=' + ctx.record_id + ' stage=' + stage +
  ' transition=' + transition);
return [{json:{record_id:ctx.record_id,decision:'EXECUTE',stage,
  target_stage:'Reject',failed_count:Number(ctx.failed_count),
  transition_link_name:transition}}];
