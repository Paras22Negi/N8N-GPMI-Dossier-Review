// n8n Code node: "Prepare Audit Requester Updates"
function auditRows(items) {
  const rows = [];
  for (const item of items) {
    const page = item.json.body ?? item.json;
    const code = Number(page.code);
    if (code === 3100) continue;
    if (code !== 3000 || !Array.isArray(page.data)) {
      throw new Error('[Audit requester] Cannot read the custom audit rows (Zoho code ' + (page.code ?? 'missing') + ').');
    }
    rows.push(...page.data);
  }
  return [...new Map(rows.map(row => [String(row.ID),row])).values()];
}
const verified = $('Blueprint Final Result').first().json;
const body = $('Normalize Incoming Payload').first().json.body || {};
const requestedBy = typeof body.requested_by === 'string' ? body.requested_by.trim().toLowerCase() : '';
const done = rows => [{json:{...verified,audit_requester_update:false,audit_requester:requestedBy,audit_rows_verified:rows}}];
if (!requestedBy) return done([]);
if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(requestedBy)) throw new Error('[Audit requester] Invalid requester email.');
const snapshot = $('Capture GPDL Audit Snapshot').first().json;
const beforeIds = new Set(snapshot.audit_before_ids);
const afterRows = auditRows($input.all());
const newRows = afterRows.filter(row=>!beforeIds.has(String(row.ID)));
const transitionNames = ['Execute Blueprint Transition (MCP)','Execute Reviewed Transition (MCP)','Execute Reject Fallback (MCP)'];
let confirmedTransitions = 0;
let attemptedTransitions = 0;
// Count EVERY attempt: all runs of each transition node, success (output 0) AND error (output 1) branches.
// $(name).all() alone returns only the last run's output 0, so an attempt that errored on the MCP side
// (e.g. "terminated") but was still applied by Zoho was invisible and raised a false "Ambiguous" error.
for (const name of transitionNames) {
  const node = $(name);
  if (!node.isExecuted) continue;
  for (let run = 0; run < 20; run++) {
    let runItems = 0;
    for (const branch of [0, 1]) {
      let items = [];
      try { items = node.all(branch, run) || []; } catch (e) { items = []; }
      for (const item of items) {
        runItems++;
        attemptedTransitions++;
        const result = item.json.structuredContent ?? item.json;
        if (branch === 0 && result.status !== 'failure' && Number(result.data?.code) === 3000) confirmedTransitions++;
      }
    }
    if (!runItems) break; // no further runs of this node
  }
}
// This run attempted no transition (SKIP / HELD / STALE): any new audit rows belong to users or other
// review runs, so there is nothing of ours to stamp.
if (!attemptedTransitions) return done([]);
const expectedStatuses = verified.stage === 'Reject' ? ['Reject'] : ['Pending Review','Pending Approval'];
const distinctStatuses = new Set(newRows.map(row=>String(row.Status))).size === newRows.length;
const rowsValid = newRows.length > 0
  && newRows.every(row=>expectedStatuses.includes(String(row.Status)))
  && distinctStatuses
  && newRows.some(row=>String(row.Status) === String(verified.stage));
// MCP call may be terminated/timed out while Zoho still executed the transition (and a retry may add another).
// Accept the workflow's own state re-read (VERIFIED) as confirmation when every new row is valid/distinct
// and the row count does not exceed the number of transition attempts (errored ones included).
const stateConfirmed = verified.result === 'VERIFIED' && rowsValid && newRows.length <= attemptedTransitions;
const effectiveTransitions = stateConfirmed ? Math.max(confirmedTransitions, newRows.length) : confirmedTransitions;
if (!newRows.length && !effectiveTransitions) return done([]);
if (!effectiveTransitions || newRows.length !== effectiveTransitions || !rowsValid) {
  throw new Error('[Audit requester] Ambiguous new audit rows for GPDL ' + verified.record_id
    + '; rows=' + newRows.length + ', confirmed transitions=' + confirmedTransitions
    + ', attempted=' + attemptedTransitions + ', state-confirmed=' + stateConfirmed + '.');
}
const batch = String(body.batch_id || '').trim();
if (!batch) throw new Error('[Audit requester] Missing review batch.');
const names = [...new Set((snapshot.audit_before_rows || [])
  .filter(row=>String(row.Email || '').trim().toLowerCase() === requestedBy)
  .map(row=>String(row.By || '').trim()).filter(Boolean))];
const username = typeof body.requested_by_name === 'string' && body.requested_by_name.trim()
  ? body.requested_by_name.trim() : names.length === 1 ? names[0] : requestedBy;
const marker = 'GPMI-AI-REVIEW-BATCH:' + batch;
const updates = newRows.filter(row=>String(row.Email || '').trim().toLowerCase() !== requestedBy
  || String(row.By || '') !== username || !String(row.Comments || '').includes(marker));
if (!updates.length) return done(newRows.map(row=>String(row.ID)));
if ($runIndex > 0) throw new Error('[Audit requester] Creator did not retain the requested By/Email values after the update.');
return updates.map(row=>{
  const existing = String(row.Comments || '');
  const note = 'AI Review requested by ' + requestedBy + ' (' + username
    + '). Automated transition through the integration account. ' + marker;
  const comments = existing.includes(marker) ? existing : [existing,note].filter(Boolean).join('\n');
  return {json:{...verified,audit_requester_update:true,audit_row_id:String(row.ID),
    audit_update_data:{By:username,Email:requestedBy,Comments:comments}}};
});
