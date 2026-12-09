// n8n Code node: "Merge Binaries"
// ═══════════════════════════════════════════════════════════════
// Main GPMI Review workflow — Code Node: "Merge Binaries"
// Mode: Run Once for All Items
// ---------------------------------------------------------------
// Position:  HTTP Request (download) → [THIS NODE] → Primary Is PDF? → Extract & Prepare / Handle Primary PDF
//
// Collects the N separately-downloaded items (each holding one file under
// binary.data, per the HTTP Request node's "Put Output File in Field")
// back into ONE item whose binary object has keys "primary_document" /
// "reference_documents_0" / "reference_documents_1" / ... — exactly the
// shape Extract & Prepare already expects (it does
// allKeys.filter(k => k.startsWith('primary_document')) /
// .filter(k => k.startsWith('reference_documents'))), so Extract & Prepare
// itself needs NO changes.
//
// Also renames each file to the {gpdl_reference}-{document_name}-
// {product_code}{ext} convention, deriving the extension from the
// downloaded mimeType.
//
// NOTE: n8n's HTTP Request node REPLACES each item's json with the response
// metadata — it does NOT pass through the fields set in "Prepare Download
// List" (binary_key, document_name, gpdl_reference, pipeline_key, etc.).
// HTTP Request processes items 1:1 in order, so we re-pair each downloaded
// item with its original metadata by INDEX via $('Prepare Download List').
//
// IMPORTANT: pipeline_key / gpmi_record_id / primary_gpdl_record_id are
// preserved in THIS node's own json output. Extract & Prepare's output does
// NOT carry these fields forward — so any LATER node in this same execution
// (e.g. the future "update Zoho Creator with report URL" step) must
// reference them via:
//   {{ $('Merge Binaries').first().json.primary_gpdl_record_id }}
//   {{ $('Merge Binaries').first().json.pipeline_key }}
// This works because each GATE call triggers a separate execution of this
// workflow, and this node runs exactly once per execution.
//
// primaryIsPdf: true when the primary_document itself is a PDF. The
// downstream "Primary Is PDF?" IF node reads this flag to send PDF
// primaries to "Handle Primary PDF" instead of "Extract & Prepare" (which
// only knows how to unzip/parse DOCX locally).
// ═══════════════════════════════════════════════════════════════

const downloadedItems = $input.all();
const originalItems = $('Prepare Download List').all();

const binary = {};
let passthrough = {};
let primaryIsPdf = false;

for (let i = 0; i < downloadedItems.length; i++) {
  const meta = originalItems[i].json;
  const srcBinary = downloadedItems[i].binary?.data;
  if (!srcBinary) continue;

  const key = meta.binary_key;
  const contentType = (srcBinary.mimeType || '').toLowerCase();
  let ext = '.bin';
  if (contentType.includes('pdf')) ext = '.pdf';
  else if (contentType.includes('wordprocessingml') || contentType.includes('msword')) ext = '.docx';

  binary[key] = {
    ...srcBinary,
    fileName: `${meta.gpdl_reference}-${meta.document_name}-${meta.product_code}${ext}`,
  };

  if (key === 'primary_document') {
    primaryIsPdf = ext === '.pdf';
    passthrough = {
      pipeline_key: meta.pipeline_key,
      batch_id: meta.batch_id,
      gpmi_record_id: meta.gpmi_record_id,
      primary_gpdl_record_id: meta.primary_gpdl_record_id,
      primaryIsPdf,
    };
  }
}

return [{ json: passthrough, binary }];

