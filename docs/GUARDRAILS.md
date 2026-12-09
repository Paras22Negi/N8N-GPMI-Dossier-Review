# Guardrails against LLM and integration failures

Regulatory reviews must never pass **silently incomplete**. Every guardrail below exists because of a real
failure seen in production executions.

## LLM output

| Failure | Guardrail | Where |
|---|---|---|
| Model returns nothing (e.g. a reasoning model spends its whole token budget thinking) | Blank output is detected and the chunk is re-run | `Check Empty AI Output`, `Blank AI Output?` |
| Answer cut off mid-JSON (interrupted stream) | Brace scanning that understands strings and escapes. A complete object followed by trailing prose is **not** flagged; an object that stops before its closing brace is re-run | `Check Empty AI Output` ([src](../src/main/check-empty-ai-output.js)) |
| Valid JSON in the wrong shape (other check arrays) | Required arrays are checked; a wrong-shape answer would leave a section unaudited, so it is re-run | same |
| Model skips checks it planned | **Completeness block** appended to every prompt: the model must list `planned_ids` before writing and report `produced_count`. If any planned id is missing, the chunk is re-run; on the last attempt the answer is accepted and the gap is reported | [`prompts/main/ai-review-agent-generic.md`](../prompts/main/ai-review-agent-generic.md) |
| A model keeps failing on a chunk | **Escalation ladder:** (1) each agent node retries itself once; (2) a blank, cut-off or incomplete primary answer goes straight to the **Qwen fallback agent** for the same chunk; (3) if that is blank too, the chunk loops back for another full attempt, up to **5**, waiting 60 s × the attempt number (max 5 min) between attempts; (4) then a stop with a clear error. Chunks containing images always go to the fallback agent | `Blank AI Output?`, `Track Outer Retry Count`, `Check Outer Retry Limit` |
| Truncation repaired silently | Parsers may repair a cut-off answer, but they mark it `RECOVERED_FROM_TRUNCATION` (never `OK`) and add a reviewer remark to the report. A repaired report must not look identical to a complete one | per-type `parserMergeCode` |
| Guessing facts | COMPLIANT requires quoted evidence and its source; a failed or unavailable web lookup means INCONCLUSIVE | review prompts |
| Errored node loses images | Error outputs drop binary data, so the retry path re-attaches the chunk's images | `Track Outer Retry Count` |

## Integrations (Zoho Creator, WorkDrive, MCP)

| Failure | Guardrail |
|---|---|
| Any external call fails (record read, download, PDF extraction, upload, record update) | Same pattern everywhere: **Retry → Wait 30 s → Retries exhausted? → Stop and Error** |
| Some files fail to download | The retry pass downloads only the failed files; merging waits until the whole set is present |
| Wrong approval-stage transition | **Stage-aware routing** reads the live Blueprint stage and uses only the transition that stage offers. Link names are never guessed and never fall back across stages |
| Transition call times out but Zoho applied it anyway | The stage is re-read after the call (`Verify Blueprint State`). Audit rows are counted against **every** attempt, including errored ones, so an applied-but-timed-out call is not reported as a failure |
| Record moved by a person in the meantime | A record that has already left the expected stage and offers no valid route is logged as `STALE`, with no transition and no error |
| Rejection comment not saved | Read-after-write: the comment is read back from Creator before the run counts it as written |
| Writing "0 errors" for an incomplete review | No write when the report could not be built, or when it is incomplete with 0 failures. A 0 would make the start-of-run gate skip the document next time |
| Same document reviewed twice at once | Single-file gate: duplicate guard + FIFO queue + concurrency cap ([SINGLE-FILE-QUEUE.md](SINGLE-FILE-QUEUE.md)) |
