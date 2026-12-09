// n8n Code node: "Format Report (generic)"
// ═══════════════════════════════════════════════════════════════
// Format Report (Universal) — n8n Code Node (Text Summary)
// Works for ANY GPMI document type that shares the universal report
// schema produced by the Parse-and-Normalize node (SmPC, PIL, COA,
// MSDS, Stability, Literature Review, etc.) — nothing here is
// hardcoded to one specific document type.
//
// Schema read: { _parse_status, report_header, main_file_name,
// product_details:{api_name,generic_name,execution_date_time},
// dosage_form, strength, is_combination, product_type,
// documents_analyzed:[], document_id_checks:[], table_structure_checks:[],
// entry_checks:[{checks:[...]}] (may be empty for non-entry-based doc types),
// coverage_checks:[] (may be empty for doc types without aggregate coverage),
// bibliography_checks:[], formatting_checks:[], arithmetic_checks:[],
// recommended_actions:[], summary:{...}, reviewer_remarks:[] }
//
// The parser only computes GLOBAL totals in `summary` — per-category
// (document identity / table / entry / bibliography / formatting)
// breakdowns are computed locally here from the actual check arrays,
// so this works regardless of how many checks a given document type has.
// ═══════════════════════════════════════════════════════════════

const r = $input.item.json;
const s = r.summary || {};
const pd = r.product_details || {};
const docLabel = (r.main_file_name || 'DOCUMENT').toUpperCase();

// ── If parsing failed upstream, surface that plainly instead of a blank report ──
if (r._parse_status === 'FAILED') {
  const lines = [
    '╔══════════════════════════════════════╗',
    `  GPMI COMPLIANCE REPORT — ${docLabel}`,
    '  ⚠️  PARSE FAILED — AI output was not valid JSON',
    '╚══════════════════════════════════════╝',
    '',
    `  Error: ${r._parse_error || 'unknown'}`,
    '',
    '  Raw output preview (first 500 of up to 5000 chars captured):',
    `  ${(r._raw_ai_output || '').substring(0, 500)}...`,
  ];
  return [{ json: { ...r, text_summary: lines.join('\n') } }];
}

const icon = s.overall_status === 'COMPLIANT' ? '✅'
           : s.overall_status === 'NON_COMPLIANT' ? '❌' : '⚠️';

const docsLine = (r.documents_analyzed || [])
  .map(d => `DOC${d.doc_id}:${d.role}`)
  .join(', ');

// ── Local per-category status counter — works for any check array, any doc type ──
const OK    = st => st === 'COMPLIANT';
const ASM   = st => st === 'COMPLIANT_ASSUMED';
const NC    = st => st === 'NON_COMPLIANT';
const INC   = st => st === 'INCONCLUSIVE';
const MINOR = st => st === 'MINOR';
const SKIP  = st => st === 'SKIPPED' || st === 'SKIPPED_CONDITIONAL';

function countCategory(items) {
  const arr = items || [];
  return {
    ok:    arr.filter(c => OK(c.status)).length,
    asm:   arr.filter(c => ASM(c.status)).length,
    nc:    arr.filter(c => NC(c.status)).length,
    inc:   arr.filter(c => INC(c.status)).length,
    minor: arr.filter(c => MINOR(c.status)).length,
    skip:  arr.filter(c => SKIP(c.status)).length,
  };
}

function sectionLine(c) {
  const total = (c.ok || 0) + (c.asm || 0) + (c.nc || 0) + (c.inc || 0) + (c.minor || 0) + (c.skip || 0);
  if (total === 0) return `  [NO CHECKS]`;
  let line = `  ✅${c.ok || 0}  ℹ️${c.asm || 0}  ❌${c.nc || 0}  ⚠️${c.inc || 0}`;
  if (c.minor) line += `  🟡${c.minor}`;
  if (c.skip) line += `  ⏭️${c.skip}`;
  return line;
}

// ── Render a generic named section only if that check array actually has entries ──
// (a document type with no table_structure checks, no bibliography, etc. simply
// omits that section rather than printing an empty/misleading one)
function renderSection(title, items) {
  if (!items || items.length === 0) return [];
  return [`── ${title} ${'─'.repeat(Math.max(0, 46 - title.length))}`, sectionLine(countCategory(items)), ''];
}

const apiName = pd.api_name || 'N/A';
const genericName = pd.generic_name || '';
const entries = r.entry_checks || [];
const checksPerEntry = entries.length > 0 ? (entries[0].checks || []).length : 0;

const lines = [
  '╔══════════════════════════════════════╗',
  `  GPMI COMPLIANCE REPORT — ${docLabel}`,
  `  Product    : ${genericName || apiName}`,
  `  API        : ${apiName}${r.api_name_secondary ? ' + ' + r.api_name_secondary : ''}`,
  `  Dosage Form: ${r.dosage_form || 'N/A'}  [${r.product_type || 'N/A'}]`,
  `  Strength   : ${r.strength || 'N/A'}`,
  `  Combination: ${r.is_combination ? 'YES' : 'NO'}`,
  `  Docs       : ${(r.documents_analyzed || []).length} analyzed`,
  `  Exec. Date : ${pd.execution_date_time || 'N/A'}`,
  `  Verdict    : ${icon} ${s.overall_status || 'UNKNOWN'}`,
  `  Submit     : ${s.ready_for_submission ? 'YES' : 'NO'}  |  Risk: ${s.regulatory_query_risk || 'N/A'}`,
  '╚══════════════════════════════════════╝',
  '',
  `── DOCUMENTS: ${docsLine}`,
  '',
  '── TOTALS ─────────────────────────────────────────',
  `  Checks: ${s.total_checks || 0}  ✅${s.compliant || 0}  ℹ️${s.compliant_assumed || 0}  ❌${s.non_compliant || 0}  ⚠️${s.inconclusive || 0}  [skipped/conditional: ${s.skipped_conditional || 0}]`,
];
if (entries.length > 0) {
  lines.push(`  Web-Verified Entries: ${s.entries_verified_by_web || 0}/${s.entries_verified_total || entries.length}`);
}
lines.push('');

// ── Document Identity / Table Structure — present for virtually every doc type ──
lines.push(...renderSection('DOCUMENT IDENTIFICATION', r.document_id_checks));
lines.push(...renderSection('TABLE STRUCTURE', r.table_structure_checks));

// ── Entry-Level Checks — only for document types that actually have entries (e.g. Literature Review) ──
if (entries.length > 0) {
  lines.push(`── ENTRY-LEVEL CHECKS (${entries.length} entries × ${checksPerEntry} checks) ${'─'.repeat(6)}`);
  lines.push(sectionLine(countCategory(entries.flatMap(e => e.checks || []))));
  lines.push('');

  entries.forEach((entry, i) => {
    const checks = entry.checks || [];
    const statuses = checks.map(c =>
      OK(c.status) ? '✅' : NC(c.status) ? '❌' : INC(c.status) ? '⚠️' : ASM(c.status) ? 'ℹ️' : SKIP(c.status) ? '⏭️' : '—'
    ).join(' ');
    const title = (entry.title || `Entry ${entry.entry_number || i + 1}`).substring(0, 60);
    const flaggedNC = checks.some(c => NC(c.status));
    const alert = flaggedNC ? ' ⛔' : '';
    lines.push(`  #${entry.entry_number || i + 1}. ${title}${title.length >= 60 ? '…' : ''}${alert}`);
    const flagParts = [];
    if ('is_pk_study' in entry) flagParts.push(`PK:${entry.is_pk_study ? 'Y' : 'N'}`);
    if ('is_efficacy_study' in entry) flagParts.push(`EFF:${entry.is_efficacy_study ? 'Y' : 'N'}`);
    if ('is_safety_study' in entry) flagParts.push(`SAF:${entry.is_safety_study ? 'Y' : 'N'}`);
    if ('is_special_population' in entry) flagParts.push(`SPEC:${entry.is_special_population ? 'Y' : 'N'}`);
    const flagStr = flagParts.length ? `  [${flagParts.join(' ')}]` : '';
    lines.push(`      ${statuses}${flagStr}`);
  });
  lines.push('');
}

// ── Aggregate Coverage Checks — only for document types that actually define them (e.g. Literature Review's PK/Efficacy/Safety/Pediatric/Combination) ──
if ((r.coverage_checks || []).length > 0) {
  lines.push('── AGGREGATE COVERAGE CHECKS ───────────────────────────');
  lines.push(sectionLine(countCategory(r.coverage_checks)));
  const coverageFlags = [];
  if (s.pk_coverage !== undefined) coverageFlags.push(`PK: ${s.pk_coverage ? '✅' : '❌'}`);
  if (s.efficacy_coverage !== undefined) coverageFlags.push(`Efficacy: ${s.efficacy_coverage ? '✅' : '❌'}`);
  if (s.safety_coverage !== undefined) coverageFlags.push(`Safety: ${s.safety_coverage ? '✅' : '❌'}`);
  if (s.special_population_coverage !== undefined) coverageFlags.push(`Pediatric/Special Pop.: ${s.special_population_coverage ? '✅' : '⚠️ (conditional)'}`);
  if (s.combination_coverage !== undefined) coverageFlags.push(`Combination: ${s.combination_coverage ? '✅' : (r.is_combination ? '❌' : 'N/A')}`);
  if (coverageFlags.length) lines.push(`  ${coverageFlags.join('  |  ')}`);
  lines.push('');
}

// ── Bibliography / Formatting — only for document types that have them (e.g. Literature Review) ──
lines.push(...renderSection('BIBLIOGRAPHY', r.bibliography_checks));
lines.push(...renderSection('FORMATTING', r.formatting_checks));

// ── Arithmetic — only if any arithmetic checks were run ──
if ((r.arithmetic_checks || []).length > 0) {
  const arithPass = (r.arithmetic_checks || []).filter(a => a.status === 'PASS').length;
  const arithFail = (r.arithmetic_checks || []).filter(a => a.status === 'FAIL').length;
  lines.push('── ARITHMETIC ──────────────────────────────────────');
  lines.push(`  Pass: ${s.arithmetic_pass || arithPass || 0}  Fail: ${s.arithmetic_fail || arithFail || 0}`);
  lines.push('');
}

// ── Cross-Document Mismatches — only if any exist ──
if ((r.cross_document_mismatches || []).length > 0) {
  lines.push('── CROSS-DOCUMENT MISMATCHES ───────────────────────');
  (r.cross_document_mismatches || []).forEach((m, i) => {
    lines.push(`  ${i + 1}. ${m.property}: DOC1="${m.document_value}" vs ${m.ref_doc_index}="${m.ref_value}" — ${m.impact}`);
  });
  lines.push('');
}

// ── Issues / Recommended Actions ──
lines.push('── ISSUES ────────────────────────────────────────');
lines.push(`  Critical: ${s.critical_issues || 0}  Major: ${s.major_issues || 0}  Minor: ${s.minor_issues || 0}`);
if ((r.recommended_actions || []).length > 0) {
  lines.push('');
  lines.push('── RECOMMENDED ACTIONS ────────────────────────');
  (r.recommended_actions || []).forEach((a, i) => {
    lines.push(`  ${i + 1}. [${a.priority || 'N/A'}] ${a.issue || ''} — ${a.action || 'CORRECT'}: "${a.error_value || ''}" → "${a.correct_value || ''}"`);
  });
}
lines.push('');

// ── Reviewer Remarks ──
lines.push('── REVIEWER REMARKS ────────────────────────────────');
(r.reviewer_remarks || []).forEach((rm, i) => { lines.push(`  ${i + 1}. ${rm}`); });

return [{ json: { ...r, text_summary: lines.join('\n') } }];
