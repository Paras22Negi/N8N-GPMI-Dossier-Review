// n8n Code node: "Evaluate Verified Blueprint Stage"
// GPMI | post-transition verification v2 — 2026-12-03
// Zero errors: Pending Approval = done. Pending Review with "Reviewed" offered = one Reviewed attempt.
// Pending Review with "Reviewed" NOT offered = HELD: Zoho withholds Reviewed for this record, so Pending Review
// (human review) is the correct final AI stage. Anything else is a real mismatch and still fails the run.
const ctx = $('Compute Review Outcome').first().json;
const response = $input.first()?.json || {};
const info = (response.structuredContent || response).data?.blueprint_info
  || response.content?.[0]?.text?.data?.blueprint_info;
if (!info?.current_stage || !Array.isArray(info.transitions)) {
  throw new Error('POST-TRANSITION VERIFICATION FAILED: cannot read Blueprint stage for GPDL ' + ctx.record_id);
}
const stage = String(info.current_stage).trim();
const available = info.transitions.map(transition => String(transition.link_name || '').trim()).filter(Boolean);
const zero = Number(ctx.failed_count) === 0;
const target = zero ? 'Pending Approval' : 'Reject';
let decision = 'DONE';

if (stage !== target) {
  const reviewedAttempted = $('Execute Reviewed Transition (MCP)').isExecuted;
  if (zero && stage === 'Pending Review' && available.includes('Reviewed') && !reviewedAttempted) {
    decision = 'REVIEWED';
  } else if (zero && stage === 'Pending Review' && !available.includes('Reviewed')) {
    decision = 'HELD';
  } else {
    throw new Error('BLUEPRINT FINAL STATUS MISMATCH: GPDL ' + ctx.record_id
      + ' | errors=' + ctx.failed_count + ' | expected=' + target + ' | actual=' + stage
      + ' | available=' + JSON.stringify(available)
      + ' | Reviewed attempted=' + reviewedAttempted);
  }
}
console.log('[Blueprint verification] GPDL=' + ctx.record_id + ' actual=' + stage
  + ' expected=' + target + ' decision=' + decision + ' available=' + JSON.stringify(available));
return [{ json: { record_id: ctx.record_id, failed_count: ctx.failed_count,
  stage, target_stage: target, decision, available_transitions: available } }];

