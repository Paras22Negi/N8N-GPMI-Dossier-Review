# Project evolution

| Version | Period | Design | Why it changed |
|---|---|---|---|
| v1 | Jun 2026 | One main workflow, **235 nodes, 32 hard-coded branches** (a Switch per document type, each with its own split → AI → merge → parse → format nodes), triggered by a manual upload form | Every new document type or prompt change meant editing the workflow; it was heavy to load and easy to break |
| v2 | Jul 2026 | **Dossier gate** added: Zoho sends all ~65 approved documents; `detectRole()` + the `gpmi_pipeline_map` table build one job per primary document | Manual uploads did not scale to whole dossiers. A real 65-document payload showed missing role patterns (Related Substance, Sterility report), which were fixed until 32/32 pipelines fired |
| v3 | Jul–Sep 2026 | **Config-driven main review (~123 nodes):** generic Split / Agent / Parse / Format nodes load each type's code and prompt from the `GPMI Review Type Config` table and run it with `new Function` | Prompt and parser changes no longer touch the workflow; teammates tune one document type through a Data Table editor |
| v3.1 | Sep 2026 | Truncation handling: parsers repair cut-off JSON instead of failing (now 30 of 34 types), and the first types label the repair visibly (`RECOVERED_FROM_TRUNCATION` plus a reviewer remark); splitting by output scope for types that hit the output-token ceiling | A real truncated answer lost a whole report; another repair hid the loss |
| v3.2 | Oct–Nov 2026 | Qwen fallback agent with Tavily + FetchUrl; completeness block; repeated attempts per chunk (now up to 5, with growing waits). Sending raw images with chunks was tried and then switched off | The primary model sometimes cut off 3–5 of 6 chunks on large reports; a reasoning model returned blank output when its thinking used the whole token budget; chunks carrying images often came back blank |
| v3.3 | Oct–Dec 2026 | Zoho write-back through **MCP**: error count, stage-aware Blueprint transitions, verification after each transition, verified rejection comments, audit-trail stamps | Reviews became part of the approval workflow, not just a report |
| v4 | Nov–Dec 2026 | **Single-file gate**: duplicate guard, reference check, FIFO queue in a Data Table, concurrency cap counted through the n8n API, zombie-run handling | Re-review requests after fixes arrived twice, overlapped, or had no references |

## Lessons

1. **Configuration beats branches.** 32 copies of the same pipeline became one generic pipeline and a table.
2. **Never let a repair hide a failure.** A salvaged answer is labelled as salvaged, both in the data and in the report a person reads.
3. **Make the model state its plan.** Asking for `planned_ids` first turns "the model skipped checks" from invisible into detectable.
4. **Verify writes to external systems.** Timeouts do not mean failure, and success responses do not always mean the state changed; re-read the state.
5. **Queues need liveness, not just order.** Heartbeats, abandoned-ticket skipping and zombie-run detection matter as much as FIFO.
