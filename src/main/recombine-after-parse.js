// n8n Code node: "Recombine After Parse"
// Read the format code from its real source rather than off Merge
// Config's item, so it no longer depends on config being flattened in.
const parsedResult = $input.first().json;
const cfg = $('Get type config').first().json;
return [{ json: { ...parsedResult, formatReportCode: cfg.formatReportCode, formatHtmlCode: cfg.formatHtmlCode } }];
