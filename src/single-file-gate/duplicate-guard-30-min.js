// n8n Code node: "Duplicate Guard (30 min)"
// Duplicate guard: the same file (pipeline + primary document) received again within 30 minutes is not run again.
// The window is measured from the FIRST accepted receipt; duplicates do not extend it. Set body.force_rerun = true to bypass.
const WINDOW_MS = 30 * 60 * 1000;
const KEEP_MS = 24 * 60 * 60 * 1000;
const item = $input.first();
const body = (item.json && item.json.body) || {};
const pd = body.primary_document || {};
const idPart = pd.gpdl_record_id || pd.gpdl_reference || pd.download_url || '';
const key = String(body.pipeline_key || '') + '|' + String(idPart);
const now = Date.now();

const sd = $getWorkflowStaticData('global');
sd.recent = sd.recent || {};
// forget entries older than 24 h so the store stays small
for (const k of Object.keys(sd.recent)) {
  if (now - sd.recent[k].t > KEEP_MS) delete sd.recent[k];
}

const force = body.force_rerun === true || body.force_rerun === 'true';
const prev = sd.recent[key];
let duplicate = false;
let note = '';

if (!idPart) {
  note = 'no primary document id in the request: guard not applied';
} else if (prev && !force && now - prev.t < WINDOW_MS) {
  duplicate = true;
  const mins = Math.round(((now - prev.t) / 60000) * 10) / 10;
  note = 'same file received ' + mins + ' min ago (first batch ' + (prev.batch_id || '?') + ', requested by ' + (prev.requested_by || '?') + '): skipped';
} else {
  sd.recent[key] = { t: now, batch_id: body.batch_id || '', requested_by: body.requested_by || '' };
  note = force ? 'force_rerun set: guard bypassed' : prev ? 'previous receipt older than 30 min: accepted' : 'first receipt: accepted';
}

return [{ json: { ...item.json, _dedupe: { key, duplicate, note } }, pairedItem: { item: 0 } }];

