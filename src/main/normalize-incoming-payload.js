// n8n Code node: "Normalize Incoming Payload"
// GPMI REVIEW | Dual Webhook Input Normalizer v1.1
// Run on either Webhook or Webhook1; NEVER reference an inactive trigger node.
// Keep the original webhook envelope/body intact for all existing downstream consumers.
return $input.all().map((item, i) => {
  const payload = item.json || {};
  const body = payload.body;
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new Error('[Input normalizer] Incoming request has no valid JSON body');
  }
  const gpdlId = String(body.primary_document?.gpdl_record_id ?? '').trim();
  if (!/^\d+$/.test(gpdlId)) {
    throw new Error('[Input normalizer] Invalid primary_document.gpdl_record_id: ' + gpdlId);
  }
  const requestedBy = typeof body.requested_by === 'string' ? body.requested_by.trim().toLowerCase() : '';
  const url = String(payload.webhookUrl || '');
  const origin = url.endsWith('/GPMI-Review-Main') ? 'Webhook'
    : url.endsWith('/1687a0aa-872b-44ba-8560-ce2cd6720b35') ? 'Webhook1'
    : 'unknown';
  console.log('[Dual Webhook] source=' + origin +
    ' | gpdl_id=' + gpdlId +
    ' | gpdl_ref=' + String(body.primary_document.gpdl_reference ?? '') +
    ' | product=' + String(body.product_code ?? '') +
    ' | batch=' + String(body.batch_id ?? '') + ' | requested_by=' + (requestedBy || 'unavailable'));
  return { json: { ...payload, gpdl_record_id: gpdlId, gpdl_trigger: origin, requested_by: requestedBy },
    pairedItem: { item: i }, ...(item.binary ? { binary: item.binary } : {}) };
});
