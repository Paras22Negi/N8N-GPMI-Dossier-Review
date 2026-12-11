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

## Side note: experience and pathway

**First approach**
- Web search went wrong in two ways. The primary model's built-in search was configured but probably did nothing for any document type, because a required API-mode setting was missing. The only sign was a validation warning during an unrelated push. The fallback agent's search tool was never called at all. A separate test workflow found three causes stacked on each other. The prompt only said to look things up "when" possible. The tool code used `fetch`, which n8n's tool sandbox doesn't provide. And the public search instance it called now returned a bot challenge. The fix was explicit tool instructions, the old tool rewritten on n8n's own HTTP helper (it now does only Wikipedia lookups), and new Tavily search and FetchUrl tools.

**What broke in production**
- **The model provider failed in ways nothing caught.** One call sent about 79k prompt tokens and got back zero completion tokens, with no error. I added a blank-output check. My first version would have retried with an empty prompt, because the agent node passes on only its answer. The retry now re-reads the chunk's prompt from the split step. In a later incident, six of seven failed runs in one afternoon returned the same "Forbidden" error after the provider account's budget ran out. I re-ran one as a probe before re-sending the rest a minute apart.
- **My first fix to the truncation repair failed on a real answer.** The answer was cut off inside a property *name*, not a value, so closing the quote still left invalid JSON. The second version tracks whether the open string is a key or a value and drops a dangling key. Replayed on that answer, it recovered all 47 checks from what had been an empty report.
- **Not every empty report was truncation.** One Physical & Chemical report failed while its completion tokens were about half the limit. Over several revisions, the prompt had picked up a second, abandoned output schema. That schema included an instruction to write a whole HTML report inside a JSON string. The parser never read any of it. I removed those sections and kept only the schema the parser reads. Since then I compare completion tokens with the limit before assuming a failure is about size.
- **The parser dropped complete answers.** In Stability reviews, 4 of 10 chunks failed to parse. The model had copied the prompt's quoted rule text into JSON without escaping the inner quotes. A last-resort inner-quote repair recovered all 9 real failing outputs in testing. Answers that already parsed came out unchanged. The same investigation found outdated numeric limits hard-coded in that type's split code, not in its prompt.
- **A shared node lost data between steps.** The agent node passes on only its answer, so every document type's merge step got an empty document list. Every report then showed a false "no usable manifest" warning. I fixed it by re-attaching the list from the split step. The same day, the fix seemed to revert after publishing. The likely cause was an editor tab left open, which saved its old copy over the API change. Since then I check the published version, not just the draft.
- **Some "AI misses" were extraction gaps.**
  - The Word extractor appends headers and footers after the body. The model reported a header as missing while it sat at the end of the text. A prompt note now says where headers appear.
  - A placeholder monograph page with "Not Applicable" drawn as a vector watermark returned no text at all. A prompt rule now treats an empty or "Not Applicable" monograph as "no monograph exists". Separately, I added an OCR fallback for scanned pages to the extraction service. It labels each page it reads as machine-read text.
  - Some Word layouts still need work: in one flow chart built from text boxes, a line was lost because the paragraph matcher stopped at the text box's closing tag.
- **A config row lost its parser after an accidental delete.** I recovered the exact code from an earlier execution's stored config read. Identical checksums from two runs a day apart showed it was word for word.

**Trade-offs I chose**
- **Split by output scope, not input size.** For the types that hit the output ceiling, each call gets the full reference set and only the document sections its check range needs. Summaries are recomputed from the merged checks, never taken from one chunk. Repairing cut-off JSON is a safety net. Once truncation is confirmed for a type, the fix is to split that type further.
- **One generic completeness instruction.** The instruction is added in the shared split step, not written into each type's prompt. Editing the prompts would have meant pasting about 15 prompts into the Data Table by hand and checking each one.
- **Reviewer comments are checked before anything changes.** Each comment is compared against the extracted text and the report. If an absence comes from the company's own document template, the check is reported as INFO; it isn't removed. Real defects stay failed.

**What I learned**
- Test before changing a shared node. Before touching the shared extraction code, I replayed 50 saved production requests through the old and new code in a test workflow. The text was identical on every ordinary document.
- Separate copies of "the same" parser drift apart. Each config row holds its own copy, so a fix made in one row stays missing from the others until someone ports it.

**Where it could go next**
- Load one shared parser library at run time instead of per-row copies, so truncation, quote and ordering fixes reach every document type at once.
- Cover more Word layouts in the extractor, such as text boxes and other nested content.

## Note on this repository

This system runs in production at a pharmaceutical company. Shared with permission as a portfolio piece; review
prompts and company policy content are not included.

---

**Author:** Paras Negi, AI Automation Engineer · [LinkedIn](https://www.linkedin.com/in/paras-negi-43268919a) · [GitHub](https://github.com/Paras22Negi)
