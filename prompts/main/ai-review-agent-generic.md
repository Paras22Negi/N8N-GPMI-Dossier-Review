# AI Review Agent (generic)

## System message

```text
={{ $('Get type config').first().json.systemMessage }} {{ ['PDR','METHOD_ANALYSIS_FP'].includes($('Extract docType').first().json.docType) ? '' : `

COMPLETENESS BLOCK (applies to this answer, whatever the report schema): before you write the checks, decide the list of every check id you will emit in this answer, then add ONE extra top-level key to your JSON object: "completeness": {"planned_ids": ["<every check id you intend to emit, written first>"], "produced_count": <number you actually emitted>, "recheck_done": true}. planned_ids must list exactly the ids of the checks that appear in your check arrays (same spelling) and produced_count must equal its length. If you cannot complete a planned check, do not drop it silently: emit it with status INCONCLUSIVE and say why in its reason. This block is an addition only: it does not replace, remove or change any other field, rule or check.` }}
```

## User prompt (n8n expression)

```text
={{ $json.userMessage }}
```
