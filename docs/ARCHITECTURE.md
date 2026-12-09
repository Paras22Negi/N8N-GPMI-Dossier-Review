# Architecture

Three n8n workflows. Two entry points feed one review workflow.

```mermaid
flowchart TB
    subgraph Z[Zoho Creator]
        A1[Dossier approved<br/>~65 documents]
        A2[User fixes one document<br/>and requests AI review]
        R[(Document record<br/>+ Blueprint stage<br/>+ audit trail)]
    end
    A1 -->|webhook: all documents| G1[1 · Dossier gate]
    A2 -->|webhook: one document| G3[3 · Single-file gate<br/>dedup · FIFO queue · concurrency cap]
    G1 -->|one job per primary document<br/>batches of 2, 7-min spacing| M[2 · Main review<br/>~123 nodes]
    G3 -->|released when a slot is free| M
    M -->|HTML report, error count,<br/>stage transition, comments| R
```

## 1 · Dossier gate (`workflows/01-dossier-gate.json`, 14 nodes)

**Input:** `{ batch_id, gpmi_record_id, product_code, generic_name, gpmi_trade_code_data, documents: [ {gpdl_record_id, document_name, gpdl_reference, download_url, …} ] }`

1. **Get Pipeline Map:** active rows of `gpmi_pipeline_map`.
2. **Build Pipeline Items** ([`src/gate/build-pipeline-items.js`](../src/gate/build-pipeline-items.js)):
   - Tags every document with a role using `detectRole()`, about 50 ordered regex patterns. More specific patterns, such as climatic Zone IVb, sit above the general ones.
   - For each map row, it emits **one item per primary document** with its reference set, with the QQ formula always first.
   - A combination product with three API specifications gets three separate reviews against the same references.
3. **Loop in batches of 2 with a 7-minute wait** posts each job to the main review, which spreads the load on the models and the n8n server.
4. Zoho Cliq messages report "files received" and "files sent for review". A failed token read waits 15 s and retries, because a separate workflow refreshes the tokens.

`detectRole()` is kept **identical** in the gate and in the main workflow's extractor, so both always agree on a document's role.

## 2 · Main review (`workflows/02-main-review.json`, 131 nodes incl. 8 sticky notes)

One execution reviews **one primary document**.

| Stage | Nodes | What happens |
|---|---|---|
| Intake | Webhook (two paths) → `Normalize Incoming Payload` | Either gate's payload becomes one shape. `Check Prompt Test Stage` lets reviewers re-run a document to test a prompt without writing anything back. |
| Skip done work | `Get GP Record (MCP)` → `Error Count Gate` | Documents already reviewed with 0 errors are skipped, unless it is a prompt test. |
| Download | `Prepare Download List` → `Download Files` → `Download Files - Check` | A retry pass downloads **only the files that failed**; files that arrived are kept. Merging happens only once every file is present. |
| Extract | `Extract & Prepare` (DOCX, in code) · `Extract PDF` (external extraction service) · `OpenAI Vision` | DOCX is unzipped and parsed in a Code node (text, tables, embedded images; EMF/WMF skipped). PDFs go to a self-hosted extraction service. Images such as chromatograms are described by a vision model. |
| Configure | `Extract docType` → `Get type config` → `Merge Config` | Loads this document type's row from `GPMI Review Type Config`. |
| Review | `Split (generic)` → loop → `AI Review Agent (generic)` or `(fallback-qwen)` | The type's own split code cuts the document into chunks; each chunk is reviewed against the references. Chunks with images go to the fallback agent. |
| Validate | `Check Empty AI Output` → `Track Outer Retry Count` → `Check Outer Retry Limit` | Blank, cut-off or incomplete answers are re-run (see [GUARDRAILS.md](GUARDRAILS.md)). |
| Merge & report | `Parse & Merge (generic)` → `Format Report (generic)` → `Format HTML (generic)` → `Generate HTML1` → `Rename PDF` | Chunk answers are parsed, repaired or flagged and merged into one report, which is built as an **HTML file directly in code** (no external renderer); the file extension is set from the real file type. |
| Deliver | `Upload to Zoho (Pass)` → `Update Document Record` | Report uploaded to WorkDrive; link and summary written to the record. |
| Decide | `Compute Review Outcome` → `Update Error Count (MCP)` → `Decide Blueprint Action` → `Execute Blueprint Transition (MCP)` → `Verify Blueprint State (MCP)` | Moves the record through its approval stages based on the result, then verifies the move happened. |
| Explain | `Prepare Reject Comment` → `Verify Saved Reject Comment` → `Prepare Audit Requester Updates` | Writes an auditable rejection comment, reads it back to confirm, and stamps the audit trail. |

**Models** (all temperature 0, 32k max output tokens):
- **Primary agent:** DeepSeek V4.1 Flash, with built-in web search.
- **Fallback agent:** Qwen 3.7 Flash, with Tavily search and a FetchUrl tool (PubChem, monographs). A failed or unavailable lookup must be reported as INCONCLUSIVE, never guessed.
- **Images:** a vision model.

## 3 · Single-file gate (`workflows/03-single-file-gate-queue.json`, 21 nodes)

Used after a person fixes one document and asks for a new review. It is built to be safe to click twice and
safe to run while other reviews are running. Full design: [SINGLE-FILE-QUEUE.md](SINGLE-FILE-QUEUE.md).

## Contract between the workflows

Every job sent to the main review has the same shape:

```json
{
  "pipeline_key": "PIL",
  "batch_id": "…", "gpmi_record_id": "…", "product_code": "…", "generic_name": "…",
  "gpmi_trade_code_data": [ … ],
  "primary_document":    { "gpdl_record_id": "…", "document_name": "…", "gpdl_reference": "…", "download_url": "…", "role": "PIL" },
  "reference_documents": [ { …same fields… } ],
  "requested_by": "…", "force_rerun": false
}
```
