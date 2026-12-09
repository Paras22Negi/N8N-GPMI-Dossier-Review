// n8n Code node: "Decide Blueprint Action"
// GPMI | stage-aware blueprint routing v5 — 2026-12-03
// Never guess transition link names or fall back across stages.
// Error count > 0: Awaiting AI -> Reject1; Pending Review -> Reject3; Pending Approval -> Reject.
// Zero errors: Zoho decides per record whether "Reviewed" (-> Pending Approval) is offered.
//   Reviewed offered      -> Reviewed (one hop; skips Submit Review and its GPMI-Review callback)
//   Reviewed not offered  -> Awaiting AI: Submit_Review; Pending Review: HELD (final AI stage, human review)
// v5: first decision ($runIndex 0) on a record that already left Awaiting AI (moved by a user or another
//     review run) and offers no valid route -> STALE (logged, no transition) instead of throwing.
const rec = $('Compute Review Outcome').first().json;
const j = $input.first()?.json || {};
const wrapper = j.structuredContent || j;
const result = wrapper.data || {};
const info = result.blueprint_info || j.content?.[0]?.text?.data?.blueprint_info;
if (!info || !info.current_stage || !Array.isArray(info.transitions)) {
  throw new Error('BLUEPRINT STAGE LOOKUP FAILED: GPDL ' + rec.record_id +
    ' | response=' + JSON.stringify(j).slice(0,700));
}
const stage = String(info.current_stage).trim();
const links = info.transitions.map(t => String(t.link_name || '').trim()).filter(Boolean);
const count = Number(rec.failed_count);
if (!Number.isFinite(count) || count < 0) {
  throw new Error('INVALID REVIEW ERROR COUNT: GPDL ' + rec.record_id +
    ' | failed_count=' + String(rec.failed_count));
}
const zero = count === 0;
const target = zero ? 'Pending Approval' : 'Reject';
let transition = '';
let decision = 'EXECUTE';

if (stage === target) {
  decision = $runIndex > 0 ? 'DONE' : 'SKIP';
} else if (!zero) {
  const rejectByStage = {
    'Awaiting AI': 'Reject1',
    'Pending Review': 'Reject3',
    'Pending Approval': 'Reject',
  };
  const required = rejectByStage[stage];
  if (required && links.includes(required)) transition = required;
} else if (['Awaiting AI', 'Pending Review', 'Reject'].includes(stage) && links.includes('Reviewed')) {
  transition = 'Reviewed';
} else if (stage === 'Awaiting AI' && links.includes('Submit_Review')) {
  transition = 'Submit_Review';
} else if (stage === 'Pending Review') {
  decision = 'HELD';
}
if (decision === 'EXECUTE' && !transition) {
  if ($runIndex === 0 && stage !== 'Awaiting AI') {
    decision = 'STALE';
  } else {
    throw new Error('BLUEPRINT TRANSITION UNAVAILABLE: GPDL ' + rec.record_id +
      ' | errors=' + count + ' | stage=' + stage + ' | target=' + target +
      ' | available=' + JSON.stringify(links));
  }
}
console.log('[Blueprint decide] GPDL=' + rec.record_id + ' errors=' + count +
  ' current=' + stage + ' target=' + target + ' decision=' + decision +
  ' transition=' + (transition || '-') + ' available=' + JSON.stringify(links));
return [{json:{record_id:rec.record_id,failed_count:count,total_checks:rec.total_checks,
  action:rec.action,decision,stage,target_stage:target,transition_link_name:transition,
  available_transitions:links}}];

