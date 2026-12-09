// n8n Code node: "Prompt Test Result"
const recordId = $('Normalize Incoming Payload').first().json.gpdl_record_id;
const response = $input.first()?.json;
if (Number(response?.code) !== 3000 || String(response?.data?.ID ?? '') !== recordId) {
  throw new Error('[Prompt Test] Creator update could not be verified for GPDL ' + recordId
    + ' | Zoho code ' + (response?.code ?? 'unknown'));
}

const count = $('Prepare Creator Review Update').first().json.data.Error_Count ?? null;
console.log('[Prompt Test] GPDL=' + recordId + ' | AI Review saved | Error_Count='
  + (count ?? '[review count unavailable]') + ' | Blueprint transition skipped');
return [{ json: { record_id: recordId, result: 'PROMPT_TEST_REPORT_SAVED', error_count_written: count } }];
