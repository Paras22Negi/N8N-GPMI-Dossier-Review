// n8n Code node: "Download Files - Retry"
// Input = the state item from "Download Files - Check" (some files still missing).
// Retries ONLY the missing files (files already downloaded are kept in the state and are not requested again).
// After 3 retries (30 s apart) it flags __give_up and the IF after this node sends it to Stop and Error.
const MAX_RETRIES = 3;
const attempt = $runIndex + 1;
const st = $input.first().json;
const prep = $('Prepare Download List').all();
const missing = st.__missing_idx || [];
if (attempt > MAX_RETRIES) {
  const names = missing.map((i) => (prep[i] && prep[i].json && (prep[i].json.document_name || prep[i].json.binary_key)) || ('file #' + i)).join(', ');
  return [{ json: {
    __give_up: true,
    __error: 'Node "Download Files" still failing after ' + MAX_RETRIES + ' retries (30 s apart): '
      + missing.length + ' of ' + prep.length + ' file(s) never downloaded: ' + names
      + ' | last error: ' + (st.__last_error || 'unknown'),
  } }];
}
return missing.map((i) => ({
  json: { ...prep[i].json, __orig_idx: i, __retry: attempt, __give_up: false },
  pairedItem: { item: 0 },
}));

