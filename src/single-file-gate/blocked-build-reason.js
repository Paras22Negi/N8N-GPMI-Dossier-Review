// n8n Code node: "Blocked - Build Reason"
// Picks the newest "Awaiting AI" audit row of this GPDL and builds the reason to write in its Comments.
const body = $('Webhook1').first().json.body || {};
const res = $input.first().json || {};
const rows = Array.isArray(res.data) ? res.data : [];
const row = rows
  .filter((r) => r.Status === 'Awaiting AI')
  .sort((a, b) => (BigInt(b.ID) > BigInt(a.ID) ? 1 : -1))[0];
const roles = String($('Blocked - Required Roles').first().json.reference_roles || '').trim();
const reason = 'AI Review NOT run: no reference document was sent with this request'
  + (roles ? ' (' + body.pipeline_key + ' uses: ' + roles + ')' : '')
  + '. Check that the reference document is attached to this GPMI with a Document URL, then request AI Review again. Requested by '
  + (body.requested_by || 'unknown') + '.';
const old = String((row && row.Comments) || '').trim();
const comments = !old ? reason : old.includes('AI Review NOT run') ? old : old + ' | ' + reason;
return [{ json: { audit_row_id: row ? row.ID : '0', comments, reason } }];

