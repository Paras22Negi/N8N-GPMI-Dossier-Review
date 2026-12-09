// n8n Code node: "Download Files - Check"
// Runs after EVERY "Download Files" pass and keeps the state of this execution:
//  - pass 1 covers all files, a retry pass covers ONLY the files that failed (no extra API load)
//  - files that already arrived are kept (carried in this node's own output) and never re-downloaded
//  - "Merge Binaries" only receives data once EVERY file is present, as one set in the original order
const prep = $('Prepare Download List').all();
const pass = $runIndex;
const covered = pass === 0
  ? prep.map((_, i) => i)
  : $('Download Files - Retry').all().map((it) => it.json.__orig_idx);

const stored = {};
if (pass > 0) {
  const prev = $('Download Files - Check').last(0, pass - 1);
  if (prev && prev.binary) Object.keys(prev.binary).forEach((k) => { stored[k] = prev.binary[k]; });
}

const errText = (it) => {
  const e = it && it.json && it.json.error;
  if (!e) return 'no file received';
  return e.message || (typeof e === 'string' ? e : JSON.stringify(e));
};

let lastError = '';
$input.all().forEach((it, pos) => {
  const idx = covered[pos];
  if (it.binary && it.binary.data && !(it.json && it.json.error)) {
    stored['f' + idx] = it.binary.data;
  } else {
    delete stored['f' + idx];
    lastError = errText(it);
  }
});

const missing = prep.map((_, i) => i).filter((i) => !stored['f' + i]);
if (missing.length === 0) {
  return prep.map((_, i) => ({
    json: { __complete: true },
    binary: { data: stored['f' + i] },
    pairedItem: { item: i },
  }));
}
return [{
  json: { __complete: false, __missing_idx: missing, __last_error: lastError },
  binary: stored,
}];

