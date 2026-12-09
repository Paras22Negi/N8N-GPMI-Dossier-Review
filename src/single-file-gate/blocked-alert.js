// n8n Code node: "Blocked - Alert"
// Always ends in an error so the error workflow sends the alert.
const body = $('Webhook1').first().json.body || {};
const pd = body.primary_document || {};
const saved = Number(($input.first().json || {}).code) === 3000;
throw new Error('NOT QUEUED, no reference documents: GPDL ' + (pd.gpdl_reference || '?') + ' (' + (body.pipeline_key || '?')
  + '), requested by ' + (body.requested_by || 'unknown') + '. Reason ' + (saved ? 'written' : 'NOT written')
  + ' in audit trail. Record status unchanged.');

