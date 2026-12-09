// n8n Code node: "Prepare Reject Comment"
// Comment Master | prepare an auditable rejection note after VERIFIED Reject status.
const ctx = $('Compute Review Outcome').first().json;
const verified = $input.first()?.json || {};
const count = Number(ctx.failed_count);
if (ctx.action !== 'REJECT' || !(count > 0) || verified.stage !== 'Reject') {
  console.log('[Comment Master] Skip: stage=' + String(verified.stage) + ' action=' + String(ctx.action) + ' errors=' + count);
  return [];
}
const body = $('Normalize Incoming Payload').first().json.body || {};
const requestedBy = typeof body.requested_by === 'string' ? body.requested_by.trim().toLowerCase() : '';
const source = $('Parse & Merge (generic)').first().json || {};
const upload = $('Upload to Zoho (Pass)1').first().json || {};
const file = upload.data?.[0]?.attributes || {};
const reportUrl = String(file.Permalink || '').trim();
const recordId = String(ctx.record_id || '').trim();
if (!/^\d+$/.test(recordId)) throw new Error('[Comment Master] Invalid GPDL record ID: ' + recordId);
if (!/^https:\/\//.test(reportUrl)) throw new Error('[Comment Master] AI Review URL missing for GPDL ' + recordId);
const reference = String(body.primary_document?.gpdl_reference || recordId).trim();
const batchId = String(body.batch_id || '').trim();
if (!batchId) throw new Error('[Comment Master] Missing batch ID; refusing unkeyed duplicate-prone comment for ' + recordId);
const marker = 'GPMI-AI-REVIEW-BATCH:' + batchId;
const checked = [];
const groups = ['document_id_checks','table_structure_checks','coverage_checks','bibliography_checks','formatting_checks','arithmetic_checks','cross_document_mismatches'];
for (const group of groups) {
  const items = Array.isArray(source[group]) ? source[group] : [];
  for (const item of items) {
    if (Array.isArray(item?.checks)) checked.push(...item.checks);
    else checked.push(item);
  }
}
for (const e of (Array.isArray(source.entry_checks) ? source.entry_checks : [])) {
  if (Array.isArray(e.checks)) checked.push(...e.checks);
}
const seen = new Set();
const failed = [];
for (const c of checked) {
  const status = String(c?.status || c?.result || '').toUpperCase().replace(/[-\s]+/g,'_');
  if (status !== 'NON_COMPLIANT' && status !== 'FAIL') continue;
  const name = String(c?.check_point || c?.issue || c?.section || 'Non-compliant check').trim();
  if (seen.has(name)) continue;
  seen.add(name);
  const why = String(c?.reason || c?.update || c?.error_in_document || '').trim().slice(0,550);
  failed.push(name + (why ? ': ' + why : ''));
}
const summary = [
  'Automated AI Review — Reject',
  ...(requestedBy ? ['Requested by: ' + requestedBy] : []),
  'GPDL: ' + reference + ' (Creator ID ' + recordId + ')',
  'Document: ' + String(body.primary_document?.document_name || ''),
  'Product: ' + String(body.generic_name || body.product_code || ''),
  'Non-compliant checks: ' + count + ' / ' + Number(ctx.total_checks || source.summary?.total_checks || 0),
  'Findings:',
  ...(failed.length ? failed.slice(0,15).map((s,i)=>(i+1)+'. '+s) : ['See linked AI review report for individual findings.']),
  'AI Review report: ' + reportUrl,
  marker
].join('\n');
console.log('[Comment Master] Prepared record=' + recordId + ' GPDL=' + reference + ' findings=' + failed.length + ' marker=' + marker);
return [{json:{record_id:recordId,gpdl_reference:reference,stage:'Reject',
  failed_count:count,marker,report_url:reportUrl,comments:summary,requested_by:requestedBy}}];
