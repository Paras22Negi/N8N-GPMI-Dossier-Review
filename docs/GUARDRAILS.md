# Guardrails against LLM and integration failures

Regulatory reviews must never pass **silently incomplete**. Every guardrail below exists because of a real
failure seen in production executions.

## LLM output

| Failure | Guardrail | Where |
|---|---|---|
| Model returns nothing (e.g. a reasoning model spends its whole token budget thinking) | Blank output is detected and the chunk is re-run | `Check Empty AI Output`, `Blank AI Output?` |
| Model answers in prose instead of JSON | Prose-only answers (no JSON object) from the primary model are treated like blank ones | `Check Empty AI Output` |
| Answer cut off mid-JSON (interrupted stream) | String-aware brace scanning. A complete object followed by trailing prose is **not** flagged; an object that stops before its closing brace is re-run | `Check Empty AI Output` ([src](../src/main/check-empty-ai-output.js)) |
| Valid JSON in the wrong shape | For the method-of-analysis report type, answers missing the required check arrays are re-run instead of leaving a section unaudited | same |
| Model skips checks it planned | **Completeness block** appended to the prompt of every type except PDR and METHOD_ANALYSIS_FP: the model lists `planned_ids` before writing and reports `produced_count`. A planned id that never appears sends the chunk back; from the third attempt the answer is accepted and the gap is visible in the data | [`prompts/main/ai-review-agent-generic.md`](../prompts/main/ai-review-agent-generic.md) |
| A model keeps failing on a chunk | **Escalation ladder:** (1) each agent node retries itself once (5 s); (2) a blank, prose-only, cut-off or incomplete primary answer goes straight to the **Qwen fallback agent** for the same chunk; (3) a bad fallback answer, or an error thrown by either agent, goes to the outer retry: up to **5 attempts** in total, waiting 60, 120, 180 then 240 s; (4) then a stop with the pipeline, product, failing step and reason. On the fifth attempt a cut-off fallback answer is accepted and the parser treats it as a partial report | `Blank AI Output?`, `Track Outer Retry Count`, `Check Outer Retry Limit` |
| Truncated answer loses the whole report | 30 of 34 per-type parsers repair cut-off JSON and keep what was produced; 4 of them also mark the result `RECOVERED_FROM_TRUNCATION` and add a reviewer remark (being extended to the rest). If parsing fails completely, the report says FAILED and no error count is written | per-type `parserMergeCode` |
| Guessing facts | COMPLIANT requires quoted evidence and its source; the fallback agent is told to answer INCONCLUSIVE when a lookup fails, unless its own knowledge genuinely supports the fact | review prompts |

## Integrations (Zoho Creator, WorkDrive, MCP)

| Failure | Guardrail |
|---|---|
| Record read (MCP), download, PDF extraction, upload or record update fails | Two layers: the node retries itself (3 tries, 5 s apart), then the workflow loop **Retry → Wait 30 s → Retries exhausted? → Stop and Error** (3 more rounds) |
| Some files fail to download | The retry pass downloads only the failed files; merging waits until the whole set is present |
| Wrong approval-stage transition | **Stage-aware routing** reads the live Blueprint stage and uses only the transition that stage offers. Link names are never guessed and never fall back across stages |
| Transition call times out but Zoho applied it anyway | The stage is re-read after the call (`Verify Blueprint State`). Audit rows are counted against **every** attempt, including errored ones, so an applied-but-timed-out call is not reported as a failure |
| Record moved by a person in the meantime | A record that has already left the expected stage and offers no valid route is logged as `STALE`, with no transition and no error |
| Rejection comment not saved | Read-after-write: the comment is read back from Creator before the run counts it as written |
| Writing "0 errors" for an incomplete review | No write when the report could not be built, or when it is incomplete with 0 failures. A 0 would make the start-of-run gate skip the document next time |
| Same document reviewed twice at once | Single-file gate: duplicate guard + FIFO queue + concurrency cap ([SINGLE-FILE-QUEUE.md](SINGLE-FILE-QUEUE.md)) |
