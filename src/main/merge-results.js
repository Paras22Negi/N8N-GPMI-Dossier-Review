// n8n Code node: "Merge Results"
// ── MERGE DOCX + PDF RESULTS → BUILD userMessage ─────────
// This node can be triggered up to 3 times:
//   1. FALSE branch (no PDFs / before Extract PDF) — from Filter
//   2. Extract PDF branch — carries PDF text results
//   3. Analyze Image branch — carries image analysis results
// We skip runs 1 (when PDFs pending) and 3 (image analysis trigger) to avoid duplicates.

const extractItems = $("Extract & Prepare").all();
const docxItem = extractItems.find((i) => i.json._type === "docx_results");
if (!docxItem) throw new Error("Missing DOCX results from Extract & Prepare");

const pdfMetaItems = extractItems.filter((i) => i.json._type === "pdf_extract");
const inputItems = $input.all();
const triggeredByFalseBranch = inputItems.some(
  (i) => i.json._type === "docx_results",
);

// If triggered by the "Analyze Image" Code node → skip (the main run reads it via $("Analyze Image").all())
const triggeredByImageNode = inputItems.length > 0 && inputItems.every(
  (i) => "imgId" in i.json && "description" in i.json,
);
if (triggeredByImageNode) return [];

// If FALSE branch triggered us AND PDFs exist → skip this run (Extract PDF will trigger us again)
if (triggeredByFalseBranch && pdfMetaItems.length > 0) {
  return [];
}

const docs = JSON.parse(JSON.stringify(docxItem.json.docs));

// Try to get PDF extraction results (won't exist if no PDFs uploaded)
let pdfResults = [];
try {
  pdfResults = $("Extract PDF").all();
} catch (e) {
  // Extract PDF didn't run — no PDFs, that's fine
}

// Match PDF results to docs by order
const pdfDocs = docs.filter((d) => d.fileType === "pdf");
for (let i = 0; i < pdfDocs.length && i < pdfResults.length; i++) {
  const api = pdfResults[i].json;
  pdfDocs[i].paragraphCount = api.paragraphCount || 0;
  pdfDocs[i].text = api.text || "";
  if (api.fileName) pdfDocs[i].fileName = api.fileName;
  pdfDocs[i].pending = false;
}

// ── INJECT IMAGE ANALYSES ────────────────────────────────────
// Pull results from the "Analyze Image" node (won't exist if no images).
let imageAnalysisItems = [];
try {
  imageAnalysisItems = $("Analyze Image").all();
} catch (e) {
  // Analyze Image node didn't run — no images in these docs, fine
}

// Build imgId → description lookup.
// n8n's Analyze Image / OpenAI node outputs text in various fields depending on version.
const imgAnalysisMap = {};
for (const item of imageAnalysisItems) {
  const j = item.json;
  const imgId = j.imgId;
  if (!imgId) continue;
  const desc =
    j.text ||
    j.content ||
    j.output ||
    j.description ||
    (j.message && j.message.content) ||
    (Array.isArray(j.choices) && j.choices[0]?.message?.content) ||
    null;
  if (desc) imgAnalysisMap[imgId] = String(desc).trim();
}

// Replace [IMAGE:imgId=N] tokens with [IMAGE_ANALYSIS(N): "..."] in every doc text.
// Capped at 800 chars per description to avoid bloating the prompt.
if (Object.keys(imgAnalysisMap).length > 0) {
  for (const d of docs) {
    if (!d.text) continue;
    d.text = d.text.replace(/\[IMAGE:imgId=(\d+)\]/g, (match, id) => {
      const desc = imgAnalysisMap[parseInt(id)];
      return desc
        ? `[IMAGE_ANALYSIS(${id}): "${desc.replace(/"/g, "'").substring(0, 800)}"]`
        : `[IMAGE:imgId=${id}:NO_ANALYSIS]`;
    });
  }
}

// ── BUILD USER MESSAGE ───────────────────────────────────
let userMessage = `Audit the PRIMARY DOCUMENT (DOC1) against the ${docs.length - 1} reference document(s) below.\nCheck every section, every ingredient row, every line.\n`;
userMessage += `\nDOCUMENT ROLES DETECTED:\n`;
for (const d of docs) {
  const typeTag = d.fileType === "pdf" ? " [PDF]" : "";
  userMessage += `- DOC${d.docId}: ${d.role} (${d.fileName})${d.isPrimary ? " [PRIMARY - UNDER REVIEW]" : ""}${typeTag}\n`;
}
for (const d of docs) {
  userMessage += `\n${"=".repeat(60)}\nDOCUMENT ${d.docId} (${d.role})\nFile: ${d.fileName}\nType: ${d.fileType.toUpperCase()}\nParagraphs: ${d.paragraphCount}\n${"=".repeat(60)}\n${d.text}\n`;
}

return [
  {
    json: {
      userMessage,
      docCount: docs.length,
      docRoles: docs.map((d) => ({
        id: d.docId,
        role: d.role,
        file: d.fileName,
        paragraphs: d.paragraphCount,
        primary: d.isPrimary,
        fileType: d.fileType,
      })),
    },
  },
];

