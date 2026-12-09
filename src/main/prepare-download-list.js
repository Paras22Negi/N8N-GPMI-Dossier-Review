// n8n Code node: "Prepare Download List"
// ═══════════════════════════════════════════════════════════════
// Main GPMI Review workflow — Code Node: "Prepare Download List"
// ---------------------------------------------------------------
// Position:  Webhook (GPMI-Review-Main) → [THIS NODE] → HTTP Request (download)
//
// Pure filtering/list-building — makes NO HTTP calls itself. Turns the one
// item from GATE's "Call Main Workflow" into N items (one per file to
// download: 1 primary + however many references), each tagged with the
// binary key it should end up under and the passthrough fields needed
// later in "Merge Binaries" and downstream (Zoho Creator callback).
// ═══════════════════════════════════════════════════════════════

const item = $input.first().json.body;
const primary = item.primary_document;
const references = item.reference_documents || [];
const productCode = item.product_code || '';

const files = [
  { ...primary, binary_key: 'primary_document' },
  ...references.map((ref, i) => ({ ...ref, binary_key: `reference_documents_${i}` })),
];

return files.map((f) => ({
  json: {
    binary_key: f.binary_key,
    download_url: f.download_url,
    document_name: f.document_name,
    gpdl_reference: f.gpdl_reference,
    gpdl_record_id: f.gpdl_record_id,
    product_code: productCode,
    pipeline_key: item.pipeline_key,
    batch_id: item.batch_id,
    gpmi_record_id: item.gpmi_record_id,
    primary_gpdl_record_id: primary.gpdl_record_id,
  },
}));

