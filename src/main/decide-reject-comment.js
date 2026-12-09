// n8n Code node: "Decide Reject Comment"
// Comment Master | idempotent check of Creator V2 GET response, including empty result code.
const base = $('Prepare Reject Comment').first().json;
const j = $input.first()?.json || {};
const response = j.structuredContent ? j.structuredContent.data : j;
const code = Number(response?.code ?? 0);
const msg = String(response?.message || j.error?.message || j.error || '');
let rows = Array.isArray(response?.data) ? response.data : null;
if (rows === null && (code === 3100 || code === 9280 || /no records found|no data available/i.test(msg))) {
  rows = [];
}
if (!rows || (code !== 3000 && code !== 3100 && code !== 9280)) {
  throw new Error('[Comment Master] Cannot verify existing comments: ' + JSON.stringify(j).slice(0,700));
}
const exists = rows.some(r => String(r.Stage || '') === 'Reject' && String(r.Comments || '').includes(base.marker));
if (exists) {
  console.log('[Comment Master] Duplicate batch comment already saved for ' + base.record_id + ' marker=' + base.marker);
  return [];
}
console.log('[Comment Master] Creating Reject comment for GPDL ' + base.record_id + ' existing=' + rows.length);
return [{json:base}];
