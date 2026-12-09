// n8n Code node: "Rename PDF"
// Detect the ACTUAL extension from what this branch's generator node produced,
// instead of assuming .pdf -- "pdf_filename" (set by "Format HTML (generic)")
// always ends in .pdf even when this branch is fed by "Generate HTML1", which
// produces a text/html binary, not a PDF. Same EXT_BY_MIME approach as the
// "Rename PDF" node in Artwork Review- RTCA.
const EXT_BY_MIME = {
  'application/pdf': 'pdf',
  'text/html': 'html',
};
const baseName = ($('Prepare PDF').first().json.pdf_filename || 'compliance_report.pdf').replace(/\.(pdf|html?)$/i, '');
const items = $input.all();

return items.map(item => {
  if (!item.binary?.data) return item;
  const mimeType = item.binary.data.mimeType || '';
  const ext =
    EXT_BY_MIME[mimeType]
    || (item.binary.data.fileExtension || '').replace(/^\./, '')
    || 'bin';
  return {
    ...item,
    binary: {
      ...item.binary,
      data: {
        ...item.binary.data,
        fileName: `${baseName}.${ext}`
      }
    }
  };
});

