// n8n Code node: "Merge Config"
// Keep the config namespaced instead of flattening it onto the document
// item. Flattening put parserMergeCode / systemMessage / splitCode in as
// siblings of the document text, which is how the split code's
// findLargestString() fallback ended up chunking the parser source
// instead of the document (execution 86485).
const docItem = $('Extract docType').item.json;
const cfg = $input.first().json;
return [{ json: { ...docItem, _config: cfg } }];
