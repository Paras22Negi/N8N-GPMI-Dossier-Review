# Single-file gate: a FIFO queue built from n8n primitives

**Problem.** After fixing a document, users request a new AI review from Zoho Creator. Three things went wrong
without a gate:
- Requests came in twice from double clicks or webhook retries.
- Several reviews started at once and overloaded the server and the model provider.
- Some requests arrived with no reference documents, which produced meaningless reviews.

**Solution.** A small queue with no external queue service: an n8n Data Table for tickets, workflow static data
for the duplicate check, and the n8n public API to count running reviews.

```mermaid
flowchart LR
    W[Webhook] --> D{Duplicate within 30 min?}
    D -- yes --> S[Skip]
    D -- no --> R{Reference documents attached?}
    R -- no --> B[Write reason to audit trail<br/>+ raise alert]
    R -- yes --> T[Take ticket<br/>status = pending]
    T --> H[Heartbeat]
    H --> C[Count running reviews<br/>via n8n API]
    C --> Q{Oldest live ticket<br/>AND a free slot?}
    Q -- no --> WT[Wait 90 s] --> H
    Q -- yes --> M[Mark released] --> F[Send to main review] --> X[Delete tickets older than 48 h]
```

## The pieces

| Node | Purpose |
|---|---|
| `Duplicate Guard (30 min)` ([src](../src/single-file-gate/duplicate-guard-30-min.js)) | Key = pipeline + primary document. The same key within 30 minutes of the last **accepted** request is skipped; skipped repeats do not extend the window. `force_rerun: true` bypasses it (and restarts the window). Requests without a primary document id are not checked. Entries older than 24 h are forgotten so the store stays small. |
| `Has References?` → `Blocked - …` ([src](../src/single-file-gate/blocked-build-reason.js)) | No reference documents means no review. The reason, including which reference types this document type expects, is written into the newest "Awaiting AI" audit-trail row, and the run ends in an error so the instance's error workflow sends an alert. The record's stage is left unchanged. |
| `Queue - Take Ticket` / `Heartbeat` | Ticket row in `gpmi_gate_queue`; `last_seen_ms` is refreshed on every loop. |
| `Count Running GPMI` | n8n API: running executions of the main review. |
| `Queue - Can Release?` ([src](../src/single-file-gate/queue-can-release.js)) | Release decision, below. |
| `Wait 90s` | Longer than 65 s, so n8n parks the waiting execution in the database instead of holding it in memory. |

## Release rules (`Queue - Can Release?`)

A ticket is released only when **both** are true:

1. **It is the oldest live pending ticket (FIFO).** A pending ticket with no heartbeat for **5 minutes** is
   treated as abandoned and skipped, so a crashed waiter cannot block the queue forever.
2. **Fewer than `MAX_PARALLEL` reviews are running** (currently **1**). The count is corrected for two real
   failure modes:
   - **Just released, not yet running:** releases in the last **60 s** count as running, because the API may
     not show them yet.
   - **Zombie executions:** "running" executions older than **120 minutes** are ignored. After a server crash,
     n8n can leave stale "running" statuses that would otherwise block the queue forever.

**If the n8n API check itself fails**, the gate does not stop. It falls back to releasing at most one review
every **15 minutes**.

Every decision returns a plain-text `reason` in the execution log, such as `waiting: 2 request(s) ahead in queue` or `releasing: 0
running (+0 just released) < 1`, so the execution log explains itself.

## Known limitations (next improvements)

- A request blocked for missing references has already used its 30-minute duplicate slot, so a corrected request within 30 minutes needs `force_rerun`. Moving the duplicate check after the reference check fixes this.
- Reviews parked in a long retry wait show as `waiting`, not `running`, in the n8n API, so the gate can release a second review while one is waiting. Counting `waiting` executions too fixes this.
- A queued request has no maximum wait, and a failed hand-off to the main review is not retried.
- The cap applies to re-review requests only; the dossier gate paces itself (two jobs every 7 minutes) and does not wait for this queue.
