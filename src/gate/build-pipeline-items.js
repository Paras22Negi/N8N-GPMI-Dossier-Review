// n8n Code node: "Build Pipeline Items"
// ═══════════════════════════════════════════════════════════════
// GPMI-Review_GATE — Code Node: "Build Pipeline Items"
// ---------------------------------------------------------------
// Position in flow:  Webhook ALL Files → Get Pipeline Map → [THIS NODE]
//
// What it does:
//   1. Runs the SAME detectRole() as the main workflow's
//      Extract-code-2docx.js against every document_name in the webhook
//      payload — kept byte-identical so GATE and the main workflow always
//      agree on role classification.
//   2. Reads the gpmi_pipeline_map rows (from "Get Pipeline Map", which
//      feeds $input of this node).
//   3. For every pipeline-map row: finds the batch documents whose role ==
//      primary_role, and the documents whose role is in reference_roles.
//   4. Emits ONE item PER primary document (duplicates — e.g. 3 API specs
//      for a combination product — each get their own audit run against the
//      same shared reference set).
//
// Output item shape:
//   {
//     pipeline_key, batch_id, gpmi_record_id, product_code, generic_name,
//     gpmi_trade_code_data,
//     primary_document: { gpdl_record_id, document_name, gpdl_reference,
//                         download_url, role },
//     reference_documents: [ {...}, {...} ]
//   }
// ═══════════════════════════════════════════════════════════════

// ── detectRole() — MUST stay identical to Extract-code-2docx.js ──
const ROLE_MAP = [
  { pattern: /method\s+of\s+analysis\s+of\s+finished/i, role: "METHOD_ANALYSIS_FP" },
  { pattern: /analytical\s+method\s+validation.*assay/i, role: "AMV_ASSAY" },
  { pattern: /analytical\s+method.*validation.*report.*micro|validation\s+report.*micro/i, role: "AMV_REPORT_MICRO" },
  { pattern: /analytical\s+method.*validation.*protocol.*micro|validation\s+protocol.*micro/i, role: "AMV_PROTOCOL_MICRO" },
  { pattern: /analytical\s+method.*validation.*microbiology/i, role: "AMV_MICRO" },
  { pattern: /analytical\s+method\s+validation.*protocol.*sterility|sterility\s+method\s+validation/i, role: "AMV_PROTOCOL_STERILITY" },
  { pattern: /analytical\s+method.*validation.*report.*sterility/i, role: "AMV_REPORT_STERILITY" },
  { pattern: /analytical\s+method.*validation.*protocol.*\bbet\b/i, role: "AMV_PROTOCOL_BET" },
  { pattern: /analytical\s+method.*validation.*report.*\bbet\b/i, role: "AMV_REPORT_BET" },
  { pattern: /analytical\s+method.*validation.*(?:report|protocol).*dissolution|validation\s+(?:report|protocol).*dissolution/i, role: "AMV_REPORT_DISSOLUTION" },
  { pattern: /analytical\s+method.*validation.*report.*related\s+substance/i, role: "AMV_REPORT_RELATED_SUBSTANCE" },
  { pattern: /analytical\s+method.*validation.*protocol.*related\s+substance/i, role: "AMV_PROTOCOL_RELATED_SUBSTANCE" },
  { pattern: /finish\s+product\s+release/i, role: "FP_RELEASE" },
  { pattern: /qualitative.*quantitative/i, role: "QQ" },
  { pattern: /specifications?\s+of\s+finished/i, role: "SPEC_FP" },
  // Zone IVB variants sit ABOVE their plain counterparts: the plain patterns have no zone qualifier and would also match IVB titles.
  { pattern: /\bstability\s+protocols?\s+and\s+reports?\s+for\s+(?:finished\s+products?|fp)\s+zone\s*(?:iv\s*b|4\s*b)\b/i, role: "STABILITY_FP_4B" },
  { pattern: /\bstability\s+protocols?\s+and\s+reports?\s+for\s+(?:api|active\s+pharmaceutical\s+ingredient)\s+zone\s*(?:iv\s*b|4\s*b)\b/i, role: "STABILITY_API_4B" },
  { pattern: /\bstability\s+protocols?\s+and\s+reports?\s+for\s+(?:finished\s+products?|fp)\b/i, role: "STABILITY_FP" },
  { pattern: /\bstability\s+protocols?\s+and\s+reports?\s+for\s+(?:api|active\s+pharmaceutical\s+ingredient)\b/i, role: "STABILITY_API" },
  { pattern: /coa\s+(for|of)\s+finished/i, role: "COA_FINISHED" },
  { pattern: /specification\s+of\s+excipients/i, role: "EXCIPIENT_SPEC" },
  { pattern: /coa\s+of\s+excipients/i, role: "COA_EXCIPIENTS" },
  { pattern: /manufacturing\s+process/i, role: "FPMP" },
  { pattern: /coa\s+for\s+api/i, role: "COA_API" },
  { pattern: /specifications?\s+of\s+api/i, role: "API_SPEC" },
  { pattern: /method\s+of\s+analysis\s+of\s+api/i, role: "METHOD_ANALYSIS_API" },
  { pattern: /product\s+development\s+report/i, role: "PDR" },
  { pattern: /in[\s-]*process[\s-]*(?:control|spec)/i, role: "FP_INPROCESS" },
  { pattern: /smpc/i, role: "SMPC" },
  { pattern: /patient\s+information|pil/i, role: "PIL" },
  { pattern: /packing\s+material\s+spec/i, role: "PACKING_SPEC" },
  { pattern: /storage\s+condition/i, role: "STORAGE" },
  { pattern: /analytical\s+method\s+validation\s+of\s+api/i, role: "AMV_API" },
  { pattern: /literature\s+review/i, role: "LITERATURE_REVIEW" },
  { pattern: /compendium\s+monograph\s*[-–]?\s*api/i, role: "MONOGRAPH_API" },
  { pattern: /compendium\s+monograph\s*[-–]?\s*(?:fp|finished)/i, role: "MONOGRAPH_FP" },
  { pattern: /chemical\s+properties/i, role: "CHEM_PROPERTIES" },
  { pattern: /physi[oc]*chemical\s+characteristics?\s+of\s+excipients/i, role: "PHYS_CHEM_EXC" },
  { pattern: /physical.*chemical/i, role: "PHYS_CHEM" },
  { pattern: /organoleptic/i, role: "ORGANOLEPTIC" },
  { pattern: /product\s+release/i, role: "PRODUCT_RELEASE" },
  { pattern: /working\s+standard\s+msds/i, role: "WS_MSDS" },
  { pattern: /finished\s+product\s+msds/i, role: "MSDS_FP" },
  { pattern: /msds/i, role: "MSDS" },
  { pattern: /api\s+summary/i, role: "API_SUMMARY" },
  { pattern: /inn.*atq/i, role: "INN_ATQ" },
  { pattern: /coa\s+for\s+packing/i, role: "COA_PACKING" },
];
function detectRole(name) {
  for (const entry of ROLE_MAP) {
    if (entry.pattern.test(name)) return entry.role;
  }
  return "REFERENCE";
}

// ⚠️ Update 'Webhook ALL Files' if your webhook trigger node has a different name.
const webhookBody = $('Webhook ALL Files').first().json.body;
const documents = webhookBody.documents || [];

// Tag every document in this batch with its detected role
const tagged = documents.map((d) => ({
  gpdl_record_id: d.gpdl_record_id,
  document_name: d.document_name,
  gpdl_reference: d.gpdl_reference,
  download_url: d.download_url,
  role: detectRole(d.document_name || ''),
}));

// gpmi_pipeline_map rows (from "Get Pipeline Map" node feeding this one)
const pipelineRows = $input.all().map((item) => item.json);

const results = [];
for (const row of pipelineRows) {
  const primaryRole = row.primary_role;
  const refRoles = (row.reference_roles || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const primaries = tagged.filter((d) => d.role === primaryRole);
  if (primaries.length === 0) continue; // this pipeline's primary doc isn't in this batch — skip

  // NEW: QQ Formula always sorted first among reference documents (stable
  // sort — everything else keeps its original relative order). Requested
  // specifically for PIL review (QQ carries the master composition list
  // PIL Section 6 must match exactly), but harmless and low-risk to apply
  // to every pipeline — it's an ordering convenience only, never changes
  // which documents are included.
  const references = tagged
    .filter((d) => refRoles.includes(d.role))
    .sort((a, b) => (a.role === 'QQ' ? -1 : 0) - (b.role === 'QQ' ? -1 : 0));

  // One item PER primary document.
  for (const primary of primaries) {
    results.push({
      json: {
        pipeline_key: primaryRole,
        batch_id: webhookBody.batch_id,
        gpmi_record_id: webhookBody.gpmi_record_id,
        product_code: webhookBody.product_code,
        // NEW: GP_Master_Index now sends a real human-readable product name
        // here (e.g. "Silver Sulfadiazine Cream USP 1% w/w"), not just a Zoho
        // record ID as before — pass it through unchanged so the main workflow
        // can use it as the ground-truth product name in its report header,
        // instead of relying on whatever the AI review agent parsed out of
        // the document text itself.
        generic_name: webhookBody.generic_name,
        // NEW: forward the Trade Code lookup array (branded/trade-name variants
        // of this generic, per market/pack — country, pack type, shelf life,
        // approval status, etc.) unchanged to every pipeline's execution. Only
        // the PIL review pipeline actually consumes this (see Split (generic)
        // in the main workflow), but it costs nothing to pass it through for
        // every pipeline_key, and keeps this node's output shape uniform.
        gpmi_trade_code_data: webhookBody.gpmi_trade_code_data || [],
        primary_document: primary,
        reference_documents: references,
      },
    });
  }
}

return results;

