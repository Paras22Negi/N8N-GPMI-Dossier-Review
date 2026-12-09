# Configuration (n8n Data Tables)

The review logic is **data, not workflow nodes**. Three Data Tables drive the system.

## `gpmi_pipeline_map`, which documents get reviewed against which

Used by the dossier gate (to build review jobs) and by the single-file gate (to explain a block).

| Column | Type | Meaning |
|---|---|---|
| `primary_role` | string | Document type that is reviewed (one review run per document of this type) |
| `reference_roles` | string, comma-separated | Document types sent with it as evidence |
| `active` | boolean | Inactive rows are skipped without deleting them |

Full production map (37 rows, 29 active): [`pipeline-map.csv`](pipeline-map.csv). Role names are standard
pharmaceutical dossier document categories (e.g. `SPEC_FP` = finished-product specification, `QQ` = qualitative /
quantitative formula, `PIL` = patient information leaflet).

## `GPMI Review Type Config`, one row per document type

| Column | Runs where | What it is |
|---|---|---|
| `docType` | lookup key | Role produced by `detectRole()` |
| `splitCode` | `Split (generic)` | JavaScript that cuts the document into review chunks and writes each chunk's `userMessage` |
| `systemMessage` | `AI Review Agent (generic)` | The review prompt for this document type |
| `parserMergeCode` | `Parse & Merge (generic)` | JavaScript that parses every chunk's JSON answer, repairs or flags truncation, and merges chunks into one report |
| `formatReportCode` | (reserved) | Optional per-type report builder. **Currently unused:** the node that would pass it on is disabled, and the universal `Format Report (generic)` runs for every type |
| `formatHtmlCode` | (reserved) | Optional per-type HTML layout. **Currently unused**, same reason; the universal `Format HTML (generic)` runs |

**How a row runs.** The generic node reads the row and executes the code column as a function body:

```js
const fn = new Function('$input', decodeHtmlEntities(cfg.splitCode));
const result = fn(shim);   // shim exposes only the document data: .all() / .first() / .last() / .item
```

- **Channel separation.** The code body only sees document data. Config values are read and used in the generic node and never passed into the sandbox, so no config text can be mistaken for document content.
- **Defensive decode.** Code pasted into the table can arrive HTML-entity-encoded from a rich-text paste, so it is decoded before running.
- **Empty column = default.** No `splitCode` means one unsplit chunk. A document type with **no config row** ends the run without a review.

34 document types are configured, about 5.5 MB of code and prompts in total; see [`doc-types.md`](doc-types.md).
One complete row is published as a worked example in [`example-PIL/`](example-PIL/). Its code is real; its prompt
is a **marked placeholder** that keeps the real section structure.

## `gpmi_gate_queue`, the single-file gate's FIFO queue

| Column | Meaning |
|---|---|
| `received_ms` | When the ticket was taken |
| `batch_id`, `dedupe_key` | Which request / file the ticket belongs to |
| `status` | `pending` → `released` |
| `last_seen_ms` | Heartbeat, updated every 90 s while the run waits |
| `released_ms` | When the run was sent to the review workflow |
| `payload` | Request body |

Design notes: [`../docs/SINGLE-FILE-QUEUE.md`](../docs/SINGLE-FILE-QUEUE.md).
