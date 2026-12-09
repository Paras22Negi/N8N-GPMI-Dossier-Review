// n8n Code node: "Verify Saved Reject Comment"
// Comment Master | read-after-write confirmation using Creator V2 GET response.
const base=$('Prepare Reject Comment').first().json;
const j=$input.first()?.json || {};
const response=j.structuredContent ? j.structuredContent.data : j;
if(Number(response?.code)!==3000 || !Array.isArray(response?.data)){
  throw new Error('[Comment Master] Read-after-write failed: '+JSON.stringify(j).slice(0,700));
}
const record=response.data.find(r=>String(r.Stage||'')==='Reject' &&
  String(r.Comments||'').includes(base.marker));
if(!record || !/^\d+$/.test(String(record.ID||''))){
  throw new Error('[Comment Master] Reject comment missing after save for GPDL '+base.record_id+' marker='+base.marker);
}
if (base.requested_by && String(record.Email || '').trim().toLowerCase() !== base.requested_by) {
  throw new Error('[Comment Master] Saved Email does not match the AI Review requester for GPDL ' + base.record_id);
}
console.log('[Comment Master] VERIFIED GPDL='+base.record_id+' Comment_ID='+record.ID+' marker='+base.marker);
return [{json:{record_id:base.record_id,comment_id:record.ID,comment_stage:record.Stage,
  comment_status:'VERIFIED',marker:base.marker,report_url:base.report_url}}];
