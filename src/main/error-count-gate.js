// n8n Code node: "Error Count Gate"
// Prompt Test can be repeated even if a previous review recorded zero errors.
const record = $input.first()?.json?.structuredContent?.data?.data;
if (!record) {
  console.log('[Error Count Gate] SKIP: GPDL record is missing or unreadable');
  return [];
}

const incoming = $('Normalize Incoming Payload').first();
const recordId = incoming.json.gpdl_record_id;
if (String(record.ID ?? '').trim() !== recordId) {
  throw new Error('[Error Count Gate] GPDL ID mismatch for ' + recordId);
}

const stageResponse = $('Check Prompt Test Stage').first().json;
const statusCode = Number(stageResponse.statusCode);
const body = stageResponse.body;
const zohoCode = Number(body?.code);
const rows = body?.data;
const match = statusCode === 200 && zohoCode === 3000 && Array.isArray(rows)
  && rows.length === 1 && String(rows[0]?.ID ?? '') === recordId;
const noMatch = (statusCode === 400 || statusCode === 200) && zohoCode === 9280;
const empty = statusCode === 200 && zohoCode === 3000 && Array.isArray(rows) && rows.length === 0;
if (!match && !noMatch && !empty) {
  throw new Error('[Prompt Test stage check] Cannot verify GPDL ' + recordId
    + ' | HTTP ' + (statusCode || 'unknown') + ' | Zoho code ' + (zohoCode || 'unknown'));
}

const raw = String(record.Error_Count ?? '').trim();
const count = raw === '' ? null : Number(raw);
const allowed = match || raw === '' || (Number.isFinite(count) && count > 0);
console.log('[Error Count Gate] GPDL=' + String(record.GPDL_Reference ?? recordId)
  + ' | Prompt Test=' + match + ' | Error_Count=' + (raw || '[blank]')
  + ' | Decision=' + (allowed ? 'PASS' : 'SKIP'));

return allowed
  ? [{ ...incoming, json: { ...incoming.json, prompt_test: match }, pairedItem: { item: 0 } }]
  : [];
