// n8n Code node: "Analyze Image"
const inputItems = $("Filter1").all();

return $input.all().map((item, i) => {
  // Each item.json may be an array wrapping the actual message
  let j = item.json;
  if (Array.isArray(j)) j = j[0];        // unwrap n8n's array wrapper

  let desc = '';
  if (Array.isArray(j?.content)) {
    desc = j.content.map(c => c.text || c.content || '').join(' ');
  }
  desc = desc || j?.text || j?.output || j?.message?.content || '';

  return {
    json: {
      imgId: inputItems[i]?.json?.imgId,
      description: String(desc).trim()
    }
  };
});

