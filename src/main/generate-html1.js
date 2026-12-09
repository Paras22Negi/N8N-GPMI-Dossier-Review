// n8n Code node: "Generate HTML1"
// Alternative to the Render-based "Generate PDF1" path — produces the report
// as an HTML binary attachment directly in this Code node: no external render
// service call, no Wake Up Render1/cold-start wait, no Render RAM/timeout cost.
// Mirrors "ART: report creation (HTML)1" in the Artwork Review- RTCA workflow.
//
// Parallel path for now, not yet wired to Rename PDF1 / Upload to Zoho —
// verify the binary shows up correctly first, then wire the rest.
const html = $('Prepare PDF').first().json.formatted_report;

return [{
  json: {},
  binary: {
    data: {
      data: Buffer.from(html, 'utf-8').toString('base64'),
      mimeType: 'text/html',
      fileName: 'report.html',
      fileExtension: 'html'
    }
  }
}];

