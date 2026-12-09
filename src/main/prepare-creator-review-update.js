// n8n Code node: "Prepare Creator Review Update"
const file = $input.first().json.data[0].attributes;
const data = { AI_Review: { value: file.FileName, url: file.Permalink } };

const gate = $('Error Count Gate');
if (gate.isExecuted && gate.first().json.prompt_test === true) {
  const review = $('Parse & Merge (generic)').first().json;
  const summary = review.summary ?? {};
  const rawCount = summary.non_compliant;
  const count = typeof rawCount === 'string' && rawCount.trim() !== '' ? Number(rawCount) : rawCount;
  const totalChecks = Number(summary.total_checks);
  if (review._parse_status !== 'FAILED' && Number.isFinite(totalChecks) && totalChecks > 0
      && Number.isSafeInteger(count) && count >= 0) {
    data.Error_Count = count;
  }
}

return [{ json: { data }, pairedItem: { item: 0 } }];
