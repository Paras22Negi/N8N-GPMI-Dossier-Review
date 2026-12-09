// n8n Code node: "Queue - Can Release?"
// QUEUE - CAN RELEASE?
// Releases this request only when (a) it is the oldest live pending ticket (FIFO) and
// (b) fewer than MAX_PARALLEL GPMI-Review executions are running.
// Edit MAX_PARALLEL to change how many reviews may run at once.
const MAX_PARALLEL = 1;
const STALE_MS = 5 * 60 * 1000;        // pending ticket without heartbeat for 5 min = abandoned, skipped
const LAG_MS = 60 * 1000;              // releases in the last 60 s may not show as running yet
const FALLBACK_GAP_MS = 15 * 60 * 1000; // used only if the n8n API check fails
const ZOMBIE_MS = 120 * 60 * 1000;     // 'running' for over 120 min = stale status after a crash, ignored

const now = Date.now();
const myId = Number($('Queue - Take Ticket').first().json.id);
const rows = $('Queue - Read Tickets').all()
  .map((i) => i.json)
  .filter((r) => r && r.id !== undefined && r.id !== null);

const pending = rows
  .filter((r) => r.status === 'pending' && (Number(r.id) === myId || now - Number(r.last_seen_ms || 0) < STALE_MS))
  .sort((a, b) => Number(a.id) - Number(b.id));
const position = pending.findIndex((r) => Number(r.id) === myId);

const released = rows.filter((r) => r.status === 'released');
const recentReleases = released.filter((r) => now - Number(r.released_ms || 0) < LAG_MS).length;
const lastReleaseMs = released.reduce((m, r) => Math.max(m, Number(r.released_ms) || 0), 0);

const resp = $input.first().json || {};
const apiOk = Array.isArray(resp.data);
// Only genuinely live runs: no stop time and started within ZOMBIE_MS.
const live = apiOk ? resp.data.filter((e) => !e.stoppedAt && now - Date.parse(e.startedAt || 0) < ZOMBIE_MS) : [];
const ignored = apiOk ? resp.data.length - live.length : 0;
const running = apiOk ? live.length : null;
const effective = apiOk ? running + recentReleases : null;

let release = false;
let reason = '';
if (position > 0) {
  reason = 'waiting: ' + position + ' request(s) ahead in queue';
} else if (!apiOk) {
  release = now - lastReleaseMs >= FALLBACK_GAP_MS;
  reason = 'n8n API check failed (' + String(resp.error && (resp.error.message || resp.error) || 'no data') + '): fallback 15-min spacing, ' + (release ? 'releasing' : 'waiting');
} else if (effective < MAX_PARALLEL) {
  release = true;
  reason = 'releasing: ' + running + ' running (+' + recentReleases + ' just released) < ' + MAX_PARALLEL;
} else {
  reason = 'waiting: ' + running + ' running (+' + recentReleases + ' just released), limit ' + MAX_PARALLEL;
}
if (ignored) reason += ' [' + ignored + ' stale running status ignored]';

return [{ json: { release, reason, ticket_id: myId, queue_position: position, pending_live: pending.length, running, ignored_stale: ignored, max_parallel: MAX_PARALLEL, checked_at: new Date(now).toISOString() } }];

