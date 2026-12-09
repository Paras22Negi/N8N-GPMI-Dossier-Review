// n8n Code node: "Compute Review Outcome"
// What the review found, and what to do in Zoho Creator about it.
//   failed_count = number of failed (NON_COMPLIANT) checks in the merged report
//   REJECT  (failed > 0)                          -> blueprint transition "Reject"        (link name Reject1)
//   SUBMIT  (no failed checks, review complete)  -> blueprint transition "Submit Review" (record lands in Pending Review)
// Returning no item stops the chain (nothing is written) when the report could not be built, or when it is incomplete with
// 0 failures: writing Error_Count = 0 would make the start-of-run gate skip this document next time.
// If the record is not in a stage that offers the transition (it should be in Awaiting AI), Zoho refuses the transition and
// the stage is left unchanged.
const TRANSITION = { REJECT: 'Reject1', SUBMIT: 'Submit_Review' };
const wb = $('Normalize Incoming Payload').first().json.body || {};
const recordId = wb.primary_document && wb.primary_document.gpdl_record_id;
const pm = $('Parse & Merge (generic)').first().json || {};
const s = pm.summary || {};
const failed = Number(s.non_compliant) || 0;
const totalChecks = Number(s.total_checks) || 0;
let action = 'NONE';
if (!recordId) action = 'NONE';
else if (pm._parse_status === 'FAILED' || totalChecks === 0) action = 'NONE';
else if (failed > 0) action = 'REJECT';
else if (pm._review_complete === false || pm._parse_status === 'PARTIAL') action = 'NONE';
else action = 'SUBMIT';
if (action === 'NONE') return [];
return [{ json: { record_id: recordId, failed_count: failed, total_checks: totalChecks, action, transition_link_name: TRANSITION[action] } }];
