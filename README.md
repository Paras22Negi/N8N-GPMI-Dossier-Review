# AI Regulatory Dossier Review — n8n (3 workflows)

Production n8n system that audits pharmaceutical **regulatory dossiers**: about 65 documents per product
(specifications, certificates of analysis, stability studies, formulas, SmPC, patient leaflets, MSDS, …).
Each document is reviewed by an LLM against the other documents that must agree with it. The result is an
HTML compliance report and an automatic move through the approval workflow in Zoho Creator.

| # | Workflow | Role | File |
|---|---|---|---|
| 1 | **Dossier gate** | Receives a whole dossier, classifies every document and fans out one review per primary document | [`01-dossier-gate.json`](workflows/01-dossier-gate.json) |
| 2 | **Main review** | Reviews one document: download, extract, chunk, LLM review, validate, merge, report, write back | [`02-main-review.json`](workflows/02-main-review.json) |
| 3 | **Single-file gate** | Re-review after a person fixes a document: duplicate guard, reference check, FIFO queue, concurrency cap | [`03-single-file-gate-queue.json`](workflows/03-single-file-gate-queue.json) |

## Demo videos

**1 · The two gates** (dossier gate + single-file queue, illustrated)

https://github.com/user-attachments/assets/4f9c9ccf-4dda-420c-8a88-6f47182d8e5a

**2 · The main review** (illustrated, plus a redacted real production run)

https://github.com/user-attachments/assets/911a86d4-1877-4859-8b55-d9134f84e511

---

## Results

| Metric | Value |
|---|---|
| Throughput | **287 document reviews in 5.3 days** (Dec 4–9, 2026), about 50 a day |
| Reliability | **267 succeeded**, 94% of finished runs. Most failures were one burst during a server crash on Dec 5 |
| Coverage | **34 document types** configured, 29 active review pipelines |
| Scale of the rules | About 5.5 MB of per-type review code and prompts, all loaded from Data Tables at run time |

Counted from the n8n execution history of the main review workflow.

## How it works

```mermaid
flowchart LR
    D[Dossier approved<br/>~65 docs] --> G1[Dossier gate<br/>classify + fan out]
    F[Document fixed<br/>re-review requested] --> G3[Single-file gate<br/>dedup · queue · cap]
    G1 --> M[Main review]
    G3 --> M
    M --> C[(Type config<br/>split · prompt · parse · format)]
    M --> A[LLM review per chunk<br/>DeepSeek → Qwen fallback]
    A --> V[Validate output<br/>blank · cut-off · incomplete]
    V --> R[Merge, HTML report,<br/>error count, approval stage]
```

Details: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)

## Techniques worth a look

**Config-driven review instead of 32 hard-coded branches** ([config/](config/))
- The first version had **235 nodes and a branch per document type**.
- The current review is one generic pipeline. For each document type it loads that type's split code, prompt and parser from a Data Table and runs the code with `new Function`.
- New document types and prompt fixes ship without touching the workflow.
- The sandboxed code only ever sees document data. Config never enters it, so prompt text can't be mistaken for content.

**Guardrails against silent failure** ([docs/GUARDRAILS.md](docs/GUARDRAILS.md))
- Blank, prose-only and cut-off (brace-scanned) answers are detected and re-run.
- **Completeness block:** for most document types the model lists its `planned_ids` first, so skipped checks become detectable.
- An escalation ladder goes from the primary model to the Qwen fallback (with Tavily and FetchUrl web tools) to another full attempt, 5 at most, with growing waits.
- 30 of 34 per-type parsers repair cut-off JSON instead of losing the report; 4 already label the repair in the report (`RECOVERED_FROM_TRUNCATION`), and the rest are being brought in line.

**Safe write-back to the approval workflow** (Zoho Creator over MCP)
- Stage-aware Blueprint routing never guesses a transition.
- The stage is re-read after every transition, because a timed-out call may still have been applied.
- Rejection comments are read back after writing.
- "0 errors" is never written for an incomplete review.

**A queue built from n8n primitives** ([docs/SINGLE-FILE-QUEUE.md](docs/SINGLE-FILE-QUEUE.md))
- A FIFO ticket table with heartbeats; abandoned tickets are skipped after 5 minutes.
- Running reviews are counted through the n8n API, adjusted for just-released runs and for "zombie" executions left behind by a crash.
- If the API is down, the gate falls back to 15-minute spacing.

**Document classification and pairing** ([src/gate/build-pipeline-items.js](src/gate/build-pipeline-items.js))
- 47 ordered regex patterns, kept in sync between the gate and the extractor, plus a pipeline map that pairs each primary document with its evidence.
- Combination products get one review per API.

## Repository layout

```text
workflows/   the three sanitized n8n exports
src/         every Code node as a .js file (gate/, main/, single-file-gate/)
prompts/     the generic agent prompt shells (per-type prompts live in the config table)
config/      Data Table schemas, the pipeline map, the 34-type index and one complete example (PIL)
docs/        architecture, guardrails, the queue design and the project history
```

## What is real and what is a placeholder

- **Real:** all three workflows, every Code node, the pipeline map, and the PIL example's split, parse and format code. Sanitized only for names, hosts and IDs.
- **Placeholder:** the per-type **review prompts and company policy tables**, which are company-confidential. [`config/example-PIL/system-message.TEMPLATE.md`](config/example-PIL/system-message.TEMPLATE.md) keeps the real 17-section prompt structure, with every body replaced by a clearly marked `[[PLACEHOLDER: …]]`.
- **Replaced:** company names, hosts, record and file IDs, credentials, MCP endpoints and Data Table IDs are `YOUR_…` / `ExamplePharma` placeholders.

## Running it yourself

1. Import the three workflows into n8n (v1.x).
2. Create the Data Tables described in [config/README.md](config/README.md), and seed `gpmi_pipeline_map` from [`config/pipeline-map.csv`](config/pipeline-map.csv).
3. Add a `GPMI Review Type Config` row per document type. Use [`config/example-PIL/`](config/example-PIL/) as the template and write your own prompt.
4. Create credentials: an OpenAI-compatible LLM provider, Zoho OAuth (Creator, WorkDrive, Cliq), a Zoho MCP server, and an n8n API key for the queue.
5. Replace the `YOUR_…` placeholders, including the PDF extraction service URL.

## Project history

From a 235-node, 32-branch workflow with manual uploads to a three-workflow, config-driven system with a queue
and verified write-back. See [docs/EVOLUTION.md](docs/EVOLUTION.md).

## Note on this repository

This system runs in production at a pharmaceutical company. Shared with permission as a portfolio piece; review
prompts and company policy content are not included.

---

**Author:** Paras Negi, AI Automation Engineer · [LinkedIn](https://www.linkedin.com/in/paras-negi-43268919a) · [GitHub](https://github.com/Paras22Negi)
