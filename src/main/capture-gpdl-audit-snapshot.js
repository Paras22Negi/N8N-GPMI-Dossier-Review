// n8n Code node: "Capture GPDL Audit Snapshot"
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
const context = $('Compute Review Outcome').first().json;
const rows = auditRows($input.all());
return [{json:{...context,audit_before_ids:rows.map(row=>String(row.ID)),audit_before_rows:rows}}];
