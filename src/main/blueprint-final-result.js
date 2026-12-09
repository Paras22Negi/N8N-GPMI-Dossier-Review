// n8n Code node: "Blueprint Final Result"
const j=$input.first()?.json || {};
const ctx=$('Compute Review Outcome').first().json;
const held=j.decision==='HELD';
const stale=j.decision==='STALE';
const outcome=held?'HELD_PENDING_REVIEW':stale?'STALE_NOT_APPLIED':'TARGET_REACHED';
console.log('[Blueprint final] GPDL='+ctx.record_id+' errors='+ctx.failed_count+
 ' result='+(j.decision||'DONE')+' outcome='+outcome+' stage='+(j.stage||'unknown')+
 ' target='+(j.target_stage||'unknown'));
return [{json:{record_id:ctx.record_id,failed_count:ctx.failed_count,
  result:j.decision==='SKIP'?'ALREADY_CORRECT':stale?'STALE_NOT_APPLIED':'VERIFIED',outcome,
  hold_reason:held?'Zoho did not offer Reviewed for this record; left in Pending Review for human review'
    :stale?('Record left Awaiting AI during the review (now '+(j.stage||'unknown')+'); AI result ('
      +ctx.failed_count+' error(s)) not applied - human decision needed'):'',
  stage:j.stage,target_stage:j.target_stage,source:j.decision||'DONE'}}];
