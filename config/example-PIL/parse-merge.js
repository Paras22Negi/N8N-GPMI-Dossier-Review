// ═══════════════════════════════════════════════════════════════════════
// PIL — parserMergeCode (Data Table Code Contract: GPMI Review
// Type Config). Executed by the shared wrapper node, exactly once,
// with every chunk's AI Review Agent output available at once via
// $input.all() — see guideline_for_code for the full contract.
//
// Handles the two shapes a PIL chunk can currently arrive in:
//   - TYPE 0 (checked first): already-universal chunks — the
//     updated PIL prompt emits the final 6-bucket schema directly,
//     per chunk, tagged with document_sequence_no/paragraph_order
//     for merge-time ordering.
//   - TYPE 2 (fallback): the legacy pre-migration PIL shape
//     (identity_checks, composition_checks, ... category arrays),
//     merged and counted through the shared status engine below.
//
// Both paths funnel into buildReport() as the last step, so the
// output shape is guaranteed identical to what the hardcoded,
// universal formatReportCode/formatHtmlCode nodes expect — no
// per-docType formatter needed (see guideline_for_code, point 5).
//
// Fully self-contained: no $input.item, no $('NodeName')
// references, no reliance on $json/$now/$getWorkflowStaticData.
// ═══════════════════════════════════════════════════════════════════════

// ═══════════════════════════════════════════════════════════════════════
// SHARED: robust JSON extraction / repair
// ═══════════════════════════════════════════════════════════════════════
function sanitizeControlChars(str) {
  let result = '', inString = false, escape = false;
  for (let i = 0; i < str.length; i++) {
    const ch = str[i], code = ch.charCodeAt(0);
    if (escape) { result += ch; escape = false; continue; }
    if (ch === '\\' && inString) { result += ch; escape = true; continue; }
    if (ch === '"') { result += ch; inString = !inString; continue; }
    if (inString && code < 32) {
      if (ch === '\n') { result += '\\n'; continue; }
      if (ch === '\r') { result += '\\r'; continue; }
      if (ch === '\t') { result += '\\t'; continue; }
      result += '\\u' + code.toString(16).padStart(4, '0');
      continue;
    }
    result += ch;
  }
  return result;
}

function repairTruncatedJson(str) {
  const start = str.indexOf('{');
  if (start === -1) return null;
  let s = str.slice(start);
  const stack = [];
  let inString = false, escape = false, lastCompleteEnd = -1;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (escape) { escape = false; continue; }
    if (ch === '\\' && inString) { escape = true; continue; }
    if (ch === '"') { inString = !inString; continue; }
    if (inString) continue;
    if (ch === '{' || ch === '[') { stack.push(ch); continue; }
    if (ch === '}' || ch === ']') { stack.pop(); if (stack.length === 0) lastCompleteEnd = i; }
  }
  if (lastCompleteEnd !== -1 && stack.length === 0) return s.slice(0, lastCompleteEnd + 1);
  let t = s;
  if (inString) t += '"';
  t = t.replace(/:\s*$/, '').replace(/,\s*$/, '').replace(/,?\s*"[^"]*"\s*$/, '').replace(/[,:\s]+$/, '');
  for (let i = stack.length - 1; i >= 0; i--) t += stack[i] === '[' ? ']' : '}';
  return t;
}

// String-aware comment stripper — the naive `.replace(/\/\/[^\n]*/g,'')`
// approach corrupts any JSON string value that happens to contain "//" —
// most commonly a URL (e.g. "https://cima.aemps.es/..."), which the PIL
// prompt now mandates citing. This version only strips `//...` and
// `/* ... */` comments when OUTSIDE a string literal, so URLs and any
// other double-slash content inside quoted values survive untouched.
function stripJsonComments(str) {
  let result = '';
  let inString = false, escape = false;
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (escape) { result += ch; escape = false; continue; }
    if (ch === '\\' && inString) { result += ch; escape = true; continue; }
    if (ch === '"') { result += ch; inString = !inString; continue; }
    if (!inString && ch === '/' && str[i + 1] === '/') {
      while (i < str.length && str[i] !== '\n') i++;
      continue;
    }
    if (!inString && ch === '/' && str[i + 1] === '*') {
      i += 2;
      while (i < str.length && !(str[i] === '*' && str[i + 1] === '/')) i++;
      i++;
      continue;
    }
    result += ch;
  }
  return result;
}

function robustParse(raw) {
  if (!raw || typeof raw !== 'string') return null;
  let str = raw.trim().replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/```\s*$/i, '');
  const san = stripJsonComments(str).replace(/,\s*([}\]])/g, '$1');
  try { return JSON.parse(san); } catch (_) {}
  const fenced = san.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fenced) { try { return JSON.parse(fenced[1].trim()); } catch (_) {} }
  const m = san.match(/\{[\s\S]*\}/);
  if (m) { try { return JSON.parse(m[0]); } catch (_) {} }
  const ctrlSan = sanitizeControlChars(san);
  try { return JSON.parse(ctrlSan); } catch (_) {}
  const m2 = ctrlSan.match(/\{[\s\S]*\}/);
  if (m2) { try { return JSON.parse(m2[0]); } catch (_) {} }
  try { const r = repairTruncatedJson(ctrlSan); if (r) return JSON.parse(r); } catch (_) {}
  try { const r = repairTruncatedJson(san); if (r) return JSON.parse(r); } catch (_) {}
  return null;
}

function rawTextOf(item) {
  const j = item.json || item;
  return j.output || j.text || j.message?.content || j.response || (j.choices && j.choices[0]?.message?.content) || '';
}

// ═══════════════════════════════════════════════════════════════════════
// SHARED: canonical status engine (drives the legacy PIL merge path)
// ═══════════════════════════════════════════════════════════════════════
const DEFAULT_STATUS_MAP = {
  'COMPLIANT': 'COMPLIANT', 'COMPLIANT_CONFIRMED': 'COMPLIANT', 'PASS': 'COMPLIANT',
  'COMPLIANT_ASSUMED': 'COMPLIANT_ASSUMED',
  'NON_COMPLIANT': 'NON_COMPLIANT', 'NON_COMPLIANT_ASSUMED': 'NON_COMPLIANT', 'FAIL': 'NON_COMPLIANT',
  'NOT_FOUND': 'NOT_FOUND',
  'NOT_APPLICABLE': 'NOT_APPLICABLE', 'N/A': 'NOT_APPLICABLE',
  'INCONCLUSIVE': 'INCONCLUSIVE', 'ANOMALY': 'ANOMALY', 'SKIPPED': 'SKIPPED', 'BLANK': 'BLANK'
};
const PIL_STATUS_MAP = {
  'Match': 'COMPLIANT', 'Partial Match': 'COMPLIANT_ASSUMED', 'Mismatch': 'NON_COMPLIANT',
  'Missing in Document': 'NOT_FOUND', 'Missing in Reference': 'NOT_FOUND', 'Unsupported Claim': 'NON_COMPLIANT',
  'Not Applicable': 'NOT_APPLICABLE', 'Reference Not Available': 'INCONCLUSIVE', 'Observation': 'INCONCLUSIVE'
};
function canonicalStatus(raw, vocabMap) {
  if (raw === undefined || raw === null || String(raw).trim() === '') return 'NOT_FOUND';
  const s = String(raw).trim();
  if (vocabMap && vocabMap[s] !== undefined) return vocabMap[s];
  return DEFAULT_STATUS_MAP[s.toUpperCase()] || 'ANOMALY';
}
function canonicalPriority(raw) {
  if (!raw) return null;
  const su = String(raw).trim().toUpperCase();
  if (su === 'CRITICAL') return 'CRITICAL';
  if (su === 'MAJOR' || su === 'HIGH') return 'MAJOR';
  if (su === 'MINOR' || su === 'MEDIUM' || su === 'LOW') return 'MINOR';
  return null;
}
function getPath(obj, path) { return path.split('.').reduce((o, k) => (o && o[k] !== undefined ? o[k] : undefined), obj); }
const SECTION_ORDER_FULL = { A:0,B:1,C:2,D:3,E:4,F:5,G:6,H:7,I:8,J:9,K:10,L:11,M:12,N:13,O:14 };
function naturalSortKey(checkId) {
  if (!checkId) return [99, 0, ''];
  const id = String(checkId).toUpperCase();
  const match = id.match(/^([A-O])(\d+)([A-Z]?)$/i);
  if (!match) return [SECTION_ORDER_FULL[id.charAt(0)] ?? 99, 999, id];
  return [SECTION_ORDER_FULL[match[1]] ?? 99, parseInt(match[2]), (match[3] || '').toLowerCase()];
}

// Only the shape PIL's own config uses survives here: checks live in a
// flat array at `spec.arrayPath`, grouped into a named section
// (`spec.sectionName`) rather than derived from an id prefix or a
// container/sub-array pairing — those modes belonged to the other five
// pipelines this file no longer handles.
function runCountingEngine(d, cfg) {
  const allChecks = [];
  (cfg.checkSources || []).forEach(spec => {
    const arr = getPath(d, spec.arrayPath);
    if (Array.isArray(arr)) arr.forEach(raw => allChecks.push({ raw, spec }));
  });

  const counts = { COMPLIANT: 0, COMPLIANT_ASSUMED: 0, NON_COMPLIANT: 0, INCONCLUSIVE: 0, NOT_FOUND: 0, NOT_APPLICABLE: 0, SKIPPED: 0, ANOMALY: 0, BLANK: 0 };
  const rawCounts = {};
  const namedSectionStats = {};
  let verifiedByDocuments = 0, verifiedByTrainedData = 0, total = 0;
  const statusField = cfg.statusField || 'status';
  const sortedChecks = [];

  allChecks.forEach(({ raw, spec }) => {
    if (!raw) return;
    const rawStatus = raw[statusField];
    rawCounts[rawStatus] = (rawCounts[rawStatus] || 0) + 1;
    const canon = canonicalStatus(rawStatus, cfg.statusVocab);
    if (canon === 'NOT_APPLICABLE') { counts.NOT_APPLICABLE++; return; }
    if (canon === 'SKIPPED') { counts.SKIPPED++; return; }
    total++;
    counts[canon] = (counts[canon] || 0) + 1;

    const sectionLabel = spec.sectionName || 'General';

    if (!namedSectionStats[sectionLabel]) namedSectionStats[sectionLabel] = { total: 0, compliant: 0, compliant_assumed: 0, non_compliant: 0, inconclusive: 0, not_applicable: 0 };
    namedSectionStats[sectionLabel].total++;
    if (canon === 'COMPLIANT') namedSectionStats[sectionLabel].compliant++;
    else if (canon === 'COMPLIANT_ASSUMED') namedSectionStats[sectionLabel].compliant_assumed++;
    else if (canon === 'NON_COMPLIANT' || canon === 'NOT_FOUND') namedSectionStats[sectionLabel].non_compliant++;
    else namedSectionStats[sectionLabel].inconclusive++;

    const foundIn = raw.found_in || [];
    if (Array.isArray(foundIn) && foundIn.length > 0) verifiedByDocuments++;
    else if (raw.trained_data_note && String(raw.trained_data_note).trim() !== '' && String(raw.trained_data_note).trim() !== '-') verifiedByTrainedData++;

    sortedChecks.push({ ...raw, status: raw[statusField], _canonical_status: canon, _section: sectionLabel });
  });

  sortedChecks.sort((a, b) => {
    const ka = naturalSortKey(a.check_id), kb = naturalSortKey(b.check_id);
    if (ka[0] !== kb[0]) return ka[0] - kb[0];
    if (ka[1] !== kb[1]) return ka[1] - kb[1];
    return ka[2].localeCompare(kb[2]);
  });

  let arithmetic = { total: 0, pass: 0, fail: 0 };
  (cfg.arithmeticSources || []).forEach(spec => {
    const arr = getPath(d, spec.arrayPath);
    if (Array.isArray(arr)) arr.forEach(a => {
      arithmetic.total++;
      const st = (a[spec.statusField] || '').toString().toUpperCase();
      if (st === 'PASS' || st === 'COMPLIANT') arithmetic.pass++;
      else if (st === 'FAIL' || st === 'NON_COMPLIANT') arithmetic.fail++;
    });
  });

  const issues = { CRITICAL: 0, MAJOR: 0, MINOR: 0 };
  if (cfg.priorityField) {
    const actionsArr = cfg.actionsPath ? (getPath(d, cfg.actionsPath) || []) : [];
    actionsArr.forEach(a => { const p = canonicalPriority(a[cfg.priorityField] || a.priority); if (p) issues[p]++; });
    sortedChecks.forEach(c => { const p = canonicalPriority(c[cfg.priorityField]); if (p && cfg.priorityField !== 'priority') issues[p]++; });
  }

  let overallStatus = 'COMPLIANT';
  if (issues.CRITICAL > 0 || counts.NON_COMPLIANT > 0 || arithmetic.fail > 0) overallStatus = 'NON_COMPLIANT';
  else if (counts.INCONCLUSIVE > 0 || counts.COMPLIANT_ASSUMED > 0) overallStatus = 'COMPLIANT_WITH_OBSERVATIONS';

  const sectionIndexTable = Object.entries(namedSectionStats).map(([section, c]) => {
    let badge = 'COMPLIANT';
    if (c.non_compliant > 0) badge = 'NON_COMPLIANT';
    else if (c.inconclusive > 0) badge = 'INCONCLUSIVE';
    else if (c.compliant_assumed > 0) badge = 'ASSUMED';
    return { section_name: section, total_checks: c.total, compliant_count: c.compliant, compliant_assumed_count: c.compliant_assumed, non_compliant_count: c.non_compliant, inconclusive_count: c.inconclusive, badge };
  });

  const configuredTopArrays = new Set([
    ...(cfg.knownArrays || []),
    ...(cfg.checkSources || []).map(s => s.arrayPath.split('.')[0])
  ]);
  const unmappedArrays = [];
  Object.keys(d).forEach(key => {
    if (configuredTopArrays.has(key)) return;
    const val = d[key];
    if (Array.isArray(val) && val.length > 0 && typeof val[0] === 'object' && val[0] !== null && (val[0].status !== undefined || val[0].compliance_status !== undefined)) {
      unmappedArrays.push(key);
    }
  });

  const anomalies = Array.isArray(d.anomaly_summary) ? [...d.anomaly_summary] : (Array.isArray(d.anomalies) ? [...d.anomalies] : []);
  sortedChecks.forEach(c => {
    if (!c.status || String(c.status).trim() === '') {
      anomalies.push({ type: 'Silent Omission', field: c.check_id || 'Unknown check', description: `Check ${c.check_id || '?'} has no status — may have been silently dropped by AI`, severity: 'MEDIUM' });
    }
  });

  return { total, counts, rawCounts, sectionIndexTable, sortedChecks, anomalies, arithmetic, issues, overallStatus, verifiedByDocuments, verifiedByTrainedData, unmappedArrays };
}

// ═══════════════════════════════════════════════════════════════════════
// CANONICAL NORMALIZER — grafted directly from the production
// "Parse AI Response — Universal GPMI Compliance Report Parser"
// (the one already used by the 15 no-split pipelines). PIL's
// assembled output is run through buildReport() below as the LAST
// step, so the final shape is guaranteed identical to what every
// other migrated pipeline already produces — instead of hand-
// maintaining a second copy of this schema that could drift.
// ═══════════════════════════════════════════════════════════════════════
const CHECK_FIELDS = ["id","check_point","test_data","status","reference_document_name","reference_file_data","public_source","public_data","reason","document_sequence_no","paragraph_order"];
function emptyCheck(prefix, idx) { const c = {}; for (const f of CHECK_FIELDS) c[f] = ""; c.id = prefix ? `${prefix}${idx + 1}` : ""; return c; }
function emptyDocAnalyzed() { return { doc_id: 0, document_name: "", role: "", index_reference: "", filename: "", paragraphs: 0 }; }
function emptySummaryIndex() { return { section: "", section_source: "DOC1_HEADING", check_ids: [], status: "", update: "" }; }
function emptyEntry() { return { entry_number: 0, title: "", authors: "", doi_url: "", checks: [], is_pk_study: false, is_efficacy_study: false, is_safety_study: false, is_special_population: false }; }
function emptyArithmeticCheck() { return { check: "", expected: "", calculated: "", status: "", working: "" }; }
function emptyCrossDocMismatch() { return { property: "", document_value: "", ref_doc_index: "", ref_value: "", public_data: "", impact: "" }; }
function emptyRecommendedAction() { return { issue: "", error_in_document: "", error_value: "", correct_value: "", supporting_documents: [], action: "CORRECT", priority: "MAJOR" }; }
function emptyInconclusiveResolution() { return { document_needed: "", reason: "", affected_items: [], items_count: 0 }; }
function emptyTranslationCheck() { return { field: "", english_value: "", spanish_value: "", status: "", reason: "" }; }
function emptySummary() {
  return { overall_status: "", ready_for_submission: false, regulatory_query_risk: "", total_checks: 0, compliant: 0, compliant_assumed: 0,
    non_compliant: 0, inconclusive: 0, skipped_conditional: 0, arithmetic_pass: 0, arithmetic_fail: 0, critical_issues: 0, major_issues: 0, minor_issues: 0,
    entries_verified_by_web: 0, entries_verified_total: 0, pk_coverage: false, efficacy_coverage: false, safety_coverage: false, special_population_coverage: false, combination_coverage: false };
}
function emptyReport() {
  return { report_header: "GPMI PHARMACEUTICAL DOSSIER COMPLIANCE REPORT", main_file_name: "", language_pass: "EN", report_title: "",
    product_details: { api_name: "", generic_name: "", execution_date_time: "" }, api_name_secondary: "", dosage_form: "", strength: "", is_combination: false, product_type: "",
    documents_analyzed: [], summary_index: [], document_id_checks: [], table_structure_checks: [], entry_checks: [], coverage_checks: [], bibliography_checks: [], formatting_checks: [],
    arithmetic_checks: [], cross_document_mismatches: [], recommended_actions: [], inconclusive_resolutions: [], translation_consistency_checks: [], summary: emptySummary(), reviewer_remarks: [] };
}
function normalizeObject(obj, templateFn) {
  const template = templateFn();
  if (obj && typeof obj === "object") { for (const key of Object.keys(template)) { if (obj[key] !== undefined) template[key] = obj[key]; } }
  return template;
}
function normalizeArray(arr, templateFn) { if (!Array.isArray(arr)) return []; return arr.map((item) => normalizeObject(item, templateFn)); }
function normalizeCheckArray(arr, idPrefix) {
  if (!Array.isArray(arr)) return [];
  return arr.map((item, idx) => {
    const c = emptyCheck(idPrefix, idx);
    if (item && typeof item === "object") { for (const f of CHECK_FIELDS) { if (item[f] !== undefined && item[f] !== "") c[f] = item[f]; } }
    return c;
  });
}
function normalizeEntryChecks(entries) {
  if (!Array.isArray(entries)) return [];
  return entries.map((e, idx) => {
    const template = emptyEntry();
    if (e && typeof e === "object") {
      template.entry_number = e.entry_number ?? idx + 1;
      template.title = e.title ?? "";
      template.authors = e.authors ?? "";
      template.doi_url = e.doi_url ?? "";
      template.is_pk_study = !!e.is_pk_study;
      template.is_efficacy_study = !!e.is_efficacy_study;
      template.is_safety_study = !!e.is_safety_study;
      template.is_special_population = !!e.is_special_population;
      template.checks = normalizeCheckArray(e.checks, `C${idx + 1}_`);
    }
    return template;
  });
}
function recomputeSummary(report, aiSummary) {
  const summary = emptySummary();
  const norm = (s) => (typeof s === "string" ? s.trim().toUpperCase() : "");
  const allChecks = [...report.document_id_checks, ...report.table_structure_checks, ...report.bibliography_checks, ...report.formatting_checks, ...report.coverage_checks, ...report.entry_checks.flatMap((e) => e.checks)];
  for (const c of allChecks) {
    const status = norm(c.status);
    if (!status) continue;
    summary.total_checks++;
    if (status === "COMPLIANT") summary.compliant++;
    else if (status === "COMPLIANT_ASSUMED" || status === "ASSUMED_COMPLIANT") summary.compliant_assumed++;
    else if (status === "NON_COMPLIANT" || status === "NON-COMPLIANT") summary.non_compliant++;
    else if (status === "INCONCLUSIVE") summary.inconclusive++;
    else if (["SKIPPED", "SKIPPED_CONDITIONAL", "NOT_APPLICABLE", "N/A"].includes(status)) summary.skipped_conditional++;
  }
  for (const a of report.arithmetic_checks) { const status = norm(a.status); if (status === "PASS") summary.arithmetic_pass++; else if (status === "FAIL") summary.arithmetic_fail++; }
  for (const r of report.recommended_actions) { const priority = norm(r.priority); if (priority === "CRITICAL") summary.critical_issues++; else if (priority === "MAJOR") summary.major_issues++; else if (priority === "MINOR") summary.minor_issues++; }
  summary.entries_verified_total = report.entry_checks.length;
  summary.entries_verified_by_web = report.entry_checks.filter((e) => e.checks.some((c) => c.public_source && c.public_source !== "")).length;
  const matchCoverage = (keyword) => report.coverage_checks.some((c) => norm(c.check_point).includes(keyword) && norm(c.status) === "COMPLIANT");
  summary.pk_coverage = matchCoverage("PK");
  summary.efficacy_coverage = matchCoverage("EFFICACY");
  summary.safety_coverage = matchCoverage("SAFETY");
  summary.special_population_coverage = matchCoverage("PEDIATRIC") || matchCoverage("SPECIAL POPULATION");
  summary.combination_coverage = matchCoverage("COMBINATION");
  summary.overall_status = aiSummary?.overall_status ?? (summary.non_compliant > 0 ? "NON_COMPLIANT" : "COMPLIANT");
  summary.ready_for_submission = typeof aiSummary?.ready_for_submission === "boolean" ? aiSummary.ready_for_submission : summary.non_compliant === 0 && summary.inconclusive === 0;
  summary.regulatory_query_risk = aiSummary?.regulatory_query_risk ?? (summary.non_compliant > 0 ? "HIGH" : summary.inconclusive > 0 ? "MEDIUM" : "LOW");
  // Invariant: a report that isn't ready for submission can never be
  // labeled COMPLIANT — if it's not fit to submit, it's non-compliant,
  // full stop. This overrides whatever the AI's own summary said.
  if (!summary.ready_for_submission) {
    summary.overall_status = "NON_COMPLIANT";
  }
  return summary;
}
function buildReport(parsed) {
  const report = emptyReport();
  report.report_header = parsed.report_header ?? report.report_header;
  report.main_file_name = parsed.main_file_name ?? "";
  report.language_pass = parsed.language_pass ?? report.language_pass;
  report.report_title = parsed.report_title ?? "";
  report.api_name_secondary = parsed.api_name_secondary ?? "";
  report.dosage_form = parsed.dosage_form ?? "";
  report.strength = parsed.strength ?? "";
  report.is_combination = !!parsed.is_combination;
  report.product_type = parsed.product_type ?? "";
  report.product_details = { api_name: parsed.product_details?.api_name ?? "", generic_name: parsed.product_details?.generic_name ?? "", execution_date_time: parsed.product_details?.execution_date_time ?? "" };
  report.documents_analyzed = normalizeArray(parsed.documents_analyzed, emptyDocAnalyzed);
  report.summary_index = normalizeArray(parsed.summary_index, emptySummaryIndex);
  report.document_id_checks = normalizeCheckArray(parsed.document_id_checks, "A");
  report.table_structure_checks = normalizeCheckArray(parsed.table_structure_checks, "B");
  report.entry_checks = normalizeEntryChecks(parsed.entry_checks);
  report.coverage_checks = normalizeCheckArray(parsed.coverage_checks, "COV");
  report.bibliography_checks = normalizeCheckArray(parsed.bibliography_checks, "D");
  report.formatting_checks = normalizeCheckArray(parsed.formatting_checks, "E");
  report.arithmetic_checks = normalizeArray(parsed.arithmetic_checks, emptyArithmeticCheck);
  report.cross_document_mismatches = normalizeArray(parsed.cross_document_mismatches, emptyCrossDocMismatch);
  report.recommended_actions = normalizeArray(parsed.recommended_actions, emptyRecommendedAction);
  report.inconclusive_resolutions = normalizeArray(parsed.inconclusive_resolutions, emptyInconclusiveResolution);
  report.translation_consistency_checks = normalizeArray(parsed.translation_consistency_checks, emptyTranslationCheck);
  report.reviewer_remarks = Array.isArray(parsed.reviewer_remarks) ? parsed.reviewer_remarks.filter((r) => typeof r === "string") : [];
  report.summary = recomputeSummary(report, parsed.summary);
  return report;
}

// ═══════════════════════════════════════════════════════════════════════
// UNIVERSAL OUTPUT SHAPE — see bucket-mapping caveat below.
// This function builds a "pre-normalized" object matching
// buildReport()'s expected input keys, and buildReport() (above)
// does the final guaranteed-shape pass.
//
// BUCKET-MAPPING CAVEAT: the 6 check buckets are semantic groupings
// the AI prompt chooses. The legacy PIL prompt doesn't natively emit
// these bucket names, so this file maps its category arrays using a
// best-guess convention (identity → document_id_checks, composition →
// table_structure_checks, everything else content-related → coverage_
// checks, document control → formatting_checks). Adjust
// PIL_NAMED_BUCKET_MAP below if PIL's real section semantics change.
// ═══════════════════════════════════════════════════════════════════════
const PIL_NAMED_BUCKET_MAP = {
  'Identity': 'document_id_checks',
  'Composition': 'table_structure_checks',
  'Excipient Warnings': 'coverage_checks',
  'Storage': 'coverage_checks',
  'Packaging': 'coverage_checks',
  'Safety': 'coverage_checks',
  'Dosage': 'coverage_checks',
  'Adverse Effects': 'coverage_checks',
  'Document Control': 'formatting_checks'
};

// Map one raw check (whatever field names its source pipeline used)
// into the universal 9-field check object.
function mapToUniversalCheck(raw) {
  const foundIn = Array.isArray(raw.found_in) ? raw.found_in.join('; ') : '';
  const foundInValues = (raw.found_in_values && typeof raw.found_in_values === 'object' && Object.keys(raw.found_in_values).length)
    ? Object.entries(raw.found_in_values).map(([k, v]) => `${k}: ${v}`).join(' | ') : '';
  return {
    id: raw.check_id || raw.id || '',
    check_point: raw.check_point || raw.field || raw.parameter_name || raw.parameter || '',
    test_data: raw.test_data ?? raw.value ?? raw.stated ?? raw.specification ?? '',
    status: raw._canonical_status || raw.status || '',
    reference_document_name: raw.reference_document_name || foundIn || raw.reference_document || '',
    reference_file_data: raw.reference_file_data || foundInValues || raw.reference_value || '',
    public_source: raw.public_source || raw.trained_data_note || raw.trained_data_source_link || '',
    public_data: raw.public_data || '',
    reason: raw.reason || raw.reasoning || ''
  };
}

// PIL's config always groups checks by a named section (see
// PIL_NAMED_BUCKET_MAP), so that's the only bucket-resolution mode
// this file needs to support.
function bucketFor(check, cfg) {
  return (cfg.namedBucketMap && cfg.namedBucketMap[check._section]) || 'coverage_checks';
}

function buildSummaryIndex(r, cfg) {
  // Group sortedChecks by their assigned bucket-section for a rollup table,
  // matching { section, section_source, check_ids, status, update } shape.
  const groups = {};
  r.sortedChecks.forEach(c => {
    const label = c._section || 'General';
    if (!groups[label]) groups[label] = { check_ids: [], statuses: [] };
    groups[label].check_ids.push(c.check_id || c.id || '');
    groups[label].statuses.push(c._canonical_status);
  });
  return Object.entries(groups).map(([section, g]) => {
    let status = 'COMPLIANT';
    if (g.statuses.includes('NON_COMPLIANT') || g.statuses.includes('NOT_FOUND')) status = 'NON_COMPLIANT';
    else if (g.statuses.includes('INCONCLUSIVE') || g.statuses.includes('ANOMALY')) status = 'INCONCLUSIVE';
    else if (g.statuses.includes('COMPLIANT_ASSUMED')) status = 'COMPLIANT_ASSUMED';
    return { section, section_source: 'SECTION_ROLLUP', check_ids: g.check_ids, status, update: '' };
  });
}

function mapMismatchToUniversal(m) {
  return {
    property: m.property || m.field || '',
    document_value: m.document_value || m.doc1_value || m.value || '',
    ref_doc_index: m.ref_doc_index || m.reference_document_name || m._component || '',
    ref_value: m.ref_value || m.reference_value || '',
    public_data: m.public_data || '',
    impact: m.impact || m.severity || ''
  };
}
function mapActionToUniversal(a) {
  return {
    issue: a.issue || a.action || '',
    error_in_document: a.error_in_document || a.field || '',
    error_value: a.error_value || a.value || '',
    correct_value: a.correct_value || '',
    supporting_documents: a.supporting_documents || a.reference_document_name ? [a.reference_document_name].filter(Boolean) : [],
    action: a.action_type || (a.action && !a.issue ? a.action : 'CORRECT'),
    priority: a.priority || 'MINOR'
  };
}

// Assemble the full universal-schema report from an engine result.
function buildUniversalOutput(d, r, cfg, extra) {
  const universalChecks = r.sortedChecks.map(c => ({ ...mapToUniversalCheck(c), _bucket: bucketFor(c, cfg), _section: c._section }));
  const buckets = { document_id_checks: [], table_structure_checks: [], entry_checks: [], coverage_checks: [], bibliography_checks: [], formatting_checks: [] };
  universalChecks.forEach(c => { const { _bucket, _section, ...clean } = c; buckets[_bucket].push(clean); });

  const documentsAnalyzed = (d.documents_analyzed || []).map(doc => ({
    doc_id: doc.doc_id ?? doc.id ?? 0,
    document_name: doc.document_name || doc.filename || doc.file || '',
    role: doc.role || '',
    index_reference: doc.index_reference || (doc.doc_id != null ? `DOC${doc.doc_id}` : ''),
    filename: doc.filename || doc.file || '',
    paragraphs: doc.paragraphs || 0
  }));

  // Pre-normalized object — buildReport() (the grafted canonical
  // normalizer) does the final guaranteed-shape pass over this.
  const preNormalized = {
    report_title: cfg.documentTypeLabel, product_type: cfg.documentTypeLabel,
    documents_analyzed: documentsAnalyzed,
    document_id_checks: buckets.document_id_checks,
    table_structure_checks: buckets.table_structure_checks,
    entry_checks: buckets.entry_checks,
    coverage_checks: buckets.coverage_checks,
    bibliography_checks: buckets.bibliography_checks,
    formatting_checks: buckets.formatting_checks,
    arithmetic_checks: d.arithmetic_checks || [],
    cross_document_mismatches: (d.cross_document_mismatches || []).map(mapMismatchToUniversal),
    recommended_actions: (d.recommended_actions || []).map(mapActionToUniversal),
    inconclusive_resolutions: d.inconclusive_resolutions || [],
    translation_consistency_checks: (d.translation_consistency || d.translation_consistency_checks || []).map(t => ({
      field: t.field || t.check_point || '', english_value: t.english_value || t.test_data || '', spanish_value: t.spanish_value || '',
      status: t.status || '', reason: t.reason || ''
    })),
    summary_index: buildSummaryIndex(r, cfg),
    summary: { overall_status: r.overallStatus, ready_for_submission: r.overallStatus === 'COMPLIANT', regulatory_query_risk: r.overallStatus === 'NON_COMPLIANT' ? 'HIGH' : r.overallStatus === 'COMPLIANT_WITH_OBSERVATIONS' ? 'MEDIUM' : 'LOW' },
    reviewer_remarks: (d.reviewer_remarks || []).map(x => typeof x === 'string' ? x : JSON.stringify(x)),
    ...extra
  };

  const report = buildReport(preNormalized);
  return { _parse_status: 'OK', document_type: cfg.documentTypeLabel, unmapped_check_arrays_detected: r.unmappedArrays, ...report };
}

// ═══════════════════════════════════════════════════════════════════════
// TYPE 0 (checked first): ALREADY-UNIVERSAL CHUNKS — the updated
// PIL prompt emits the final 6-bucket schema directly, per-chunk,
// tagged with document_sequence_no / paragraph_order for merge-time
// ordering. No per-category extraction or bucket-guessing needed
// here — the AI already decided which of the 6 buckets each finding
// belongs to (more accurate than a name heuristic, since the AI
// understands the real Data Point semantics). This merge step is
// intentionally the simplest one in this file: concatenate matching
// arrays across chunks, sort findings by document position, hand off
// to buildReport() directly.
// ═══════════════════════════════════════════════════════════════════════
const UNIVERSAL_BUCKET_KEYS = ['document_id_checks','table_structure_checks','entry_checks','coverage_checks','bibliography_checks','formatting_checks'];
const UNIVERSAL_CROSS_CUTTING_KEYS = ['arithmetic_checks','cross_document_mismatches','recommended_actions','inconclusive_resolutions','translation_consistency_checks'];

function mergeUniversalChunked(items) {
  const merged = {
    report_header: '', main_file_name: '', language_pass: '', report_title: '',
    product_details: { api_name: '', generic_name: '', execution_date_time: '' },
    api_name_secondary: '', dosage_form: '', strength: '', is_combination: false, product_type: '',
    documents_analyzed: [], reviewer_remarks: []
  };
  UNIVERSAL_BUCKET_KEYS.forEach(k => { merged[k] = []; });
  UNIVERSAL_CROSS_CUTTING_KEYS.forEach(k => { merged[k] = []; });

  const docsByIndex = new Map();
  const tocBySeq = new Map(); // document_sequence_no -> section title, from each chunk's own single table_of_contents entry
  let anyParsed = false;

  items.forEach(item => {
    const parsed = robustParse(rawTextOf(item));
    if (!parsed) return;
    anyParsed = true;

    if (!merged.report_header && parsed.report_header) merged.report_header = parsed.report_header;
    if (!merged.main_file_name && parsed.main_file_name) merged.main_file_name = parsed.main_file_name;
    if (!merged.language_pass && parsed.language_pass) merged.language_pass = parsed.language_pass;
    if (!merged.report_title && parsed.report_title) merged.report_title = parsed.report_title;
    if (parsed.product_details) {
      if (!merged.product_details.api_name && parsed.product_details.api_name) merged.product_details.api_name = parsed.product_details.api_name;
      if (!merged.product_details.generic_name && parsed.product_details.generic_name) merged.product_details.generic_name = parsed.product_details.generic_name;
    }
    if (!merged.api_name_secondary && parsed.api_name_secondary) merged.api_name_secondary = parsed.api_name_secondary;
    if (!merged.dosage_form && parsed.dosage_form) merged.dosage_form = parsed.dosage_form;
    if (!merged.strength && parsed.strength) merged.strength = parsed.strength;
    if (parsed.is_combination) merged.is_combination = true;
    if (!merged.product_type && parsed.product_type) merged.product_type = parsed.product_type;

    (parsed.documents_analyzed || []).forEach(doc => {
      if (doc && doc.doc_id != null && !docsByIndex.has(doc.doc_id)) docsByIndex.set(doc.doc_id, doc);
    });

    // Each chunk supplies exactly one table_of_contents entry for its own
    // section — collect these to label summary_index rows with real
    // section titles instead of a bare sequence number.
    (parsed.table_of_contents || []).forEach(t => {
      if (t && t.appears_in_document_order !== undefined && !tocBySeq.has(t.appears_in_document_order)) {
        tocBySeq.set(t.appears_in_document_order, t.section_title || t.section_no || `Section ${t.appears_in_document_order}`);
      }
    });

    UNIVERSAL_BUCKET_KEYS.forEach(k => { if (Array.isArray(parsed[k])) merged[k] = merged[k].concat(parsed[k]); });
    UNIVERSAL_CROSS_CUTTING_KEYS.forEach(k => { if (Array.isArray(parsed[k])) merged[k] = merged[k].concat(parsed[k]); });
    if (Array.isArray(parsed.reviewer_remarks)) merged.reviewer_remarks = merged.reviewer_remarks.concat(parsed.reviewer_remarks);
  });

  if (!anyParsed) throw new Error('mergeUniversalChunked: no chunk parsed successfully.');

  merged.documents_analyzed = Array.from(docsByIndex.values()).sort((a, b) => (a.doc_id || 0) - (b.doc_id || 0));

  // Sort every flat check bucket (not entry_checks — entries aren't
  // individually-sequenced findings) by document_sequence_no, then
  // paragraph_order, so the final report reads in Test-Document order
  // regardless of which chunk/call produced which finding.
  function sortKey(f) {
    const seq = f.document_sequence_no ?? 0;
    const para = (f.paragraph_order !== undefined && f.paragraph_order !== null) ? f.paragraph_order : Infinity;
    return [seq, para];
  }
  UNIVERSAL_BUCKET_KEYS.forEach(k => {
    if (k === 'entry_checks') return;
    merged[k].sort((a, b) => {
      const [sa, pa] = sortKey(a), [sb, pb] = sortKey(b);
      return sa !== sb ? sa - sb : pa - pb;
    });
  });

  // ── GUARANTEE GLOBALLY-UNIQUE CHECK IDS ACROSS SECTIONS ──────────────────
  // Each chunk/section call independently restarts its own check-id
  // numbering (every section's first coverage_checks entry is "COV1", the
  // next "COV2", etc.) -- confirmed in production (execution 111294, DOC1 =
  // Povidone-Iodine PIL) that this produces real collisions: "COV1" existed
  // simultaneously as the Title chunk's own product-name check AND Section
  // 1's own product-name check AND other sections' entries too, all under
  // the bare same id. Once buildReport() strips document_sequence_no via
  // the shared CHECK_FIELDS/normalizeCheckArray (used by 15 other,
  // single-call pipelines that never have this collision risk since they
  // never restart numbering mid-document), there is no way left to tell
  // which "COV1" a downstream summary_index check_ids reference actually
  // resolves to -- any rendering step that looks up a check object by its
  // bare id would silently resolve to whichever duplicate happens to match
  // first/last, not necessarily the right section's own finding. Prefix
  // every id with its own document_sequence_no HERE, before summary_index
  // is built and before buildReport ever sees them, so every id is unique
  // for the rest of the pipeline and summary_index's check_ids always
  // resolve to the one real check they were meant to.
  UNIVERSAL_BUCKET_KEYS.forEach(k => {
    if (k === 'entry_checks') return;
    (merged[k] || []).forEach(f => {
      if (f && f.id) {
        const seq = f.document_sequence_no ?? 0;
        f.id = `S${seq}-${f.id}`;
      }
    });
  });

  // ── Build summary_index: one ROLLUP row per document heading (the
  // Test Document's own section, keyed by document_sequence_no + the
  // matching table_of_contents title), plus one sub-row per individual
  // finding under that heading (the "subheadings"). Built entirely from
  // data the AI already supplies on every finding — no AI cooperation
  // needed for the rollup itself, so this can't silently come back empty
  // the way a per-chunk self-reported summary_index would.
  const activeBuckets = ['document_id_checks', 'table_structure_checks', 'coverage_checks', 'bibliography_checks', 'formatting_checks'];
  const allFindings = [];
  activeBuckets.forEach(bucket => (merged[bucket] || []).forEach(f => allFindings.push(f)));

  const bySeq = new Map();
  allFindings.forEach(f => {
    const seq = f.document_sequence_no ?? 0;
    if (!bySeq.has(seq)) bySeq.set(seq, []);
    bySeq.get(seq).push(f);
  });

  function worstStatus(findings) {
    const statuses = findings.map(f => (f.status || '').toUpperCase());
    if (statuses.includes('NON_COMPLIANT') || statuses.includes('NOT_FOUND')) return 'NON_COMPLIANT';
    if (statuses.includes('INCONCLUSIVE')) return 'INCONCLUSIVE';
    if (statuses.includes('COMPLIANT_ASSUMED')) return 'COMPLIANT_ASSUMED';
    return 'COMPLIANT';
  }

  // One row per document heading only — e.g. "Title", "1. What is X...",
  // "2. What you need to know...". NOT one row per individual check;
  // that would just be the whole check list restated under each heading,
  // which defeats the point of a *summary* index. check_ids still lists
  // every check under that heading so the count/detail is one click away
  // in the full check-array sections, without duplicating them here.
  const summaryIndex = [];
  Array.from(bySeq.keys()).sort((a, b) => a - b).forEach(seq => {
    const findings = bySeq.get(seq);
    const title = tocBySeq.get(seq) || `Section ${seq}`;
    summaryIndex.push({
      section: title,
      section_source: 'SECTION_ROLLUP',
      check_ids: findings.map(f => f.id).filter(Boolean),
      status: worstStatus(findings),
      update: ''
    });
  });
  merged.summary_index = summaryIndex;

  return merged;
}

// ═══════════════════════════════════════════════════════════════════════
// TYPE 2: PIL — legacy pre-migration shape (merge + config + assemble)
// ═══════════════════════════════════════════════════════════════════════
function mergePIL(items) {
  const parsedItems = items.map(rawTextOf).map(t => robustParse(t)).filter(Boolean);
  if (parsedItems.length === 0) throw new Error('Merge+Parse (PIL): no chunk parsed successfully.');
  const SCALAR_FIELDS = ['product_name','generic_name','dosage_form','route_of_administration','revision_date','version_code','shelf_life','manufacturer','pharmacopoeia_detected'];
  const ARRAY_SCALAR_FIELDS = ['api_names','api_strengths'];
  const merged = { document_type: 'Patient Information Leaflet', document_index_no: 2 };
  const identityDisagreements = [];
  SCALAR_FIELDS.forEach(field => {
    merged[field] = '';
    parsedItems.forEach((item, idx) => {
      const val = item[field];
      if (val && String(val).trim() !== '') {
        if (merged[field] === '') merged[field] = val;
        else if (merged[field] !== val) identityDisagreements.push({ field, kept: merged[field], value: val, chunk: `chunk ${idx + 1}` });
      }
    });
  });
  ARRAY_SCALAR_FIELDS.forEach(field => {
    merged[field] = [];
    parsedItems.forEach(item => (item[field] || []).forEach(v => { if (v && String(v).trim() !== '' && !merged[field].includes(v)) merged[field].push(v); }));
  });
  const docsByIndex = new Map();
  parsedItems.forEach(item => (item.documents_analyzed || []).forEach(doc => { if (doc && doc.index_no !== undefined && !docsByIndex.has(doc.index_no)) docsByIndex.set(doc.index_no, doc); }));
  merged.documents_analyzed = Array.from(docsByIndex.values()).sort((a, b) => a.index_no - b.index_no);
  const tocBySeq = new Map();
  parsedItems.forEach(item => (item.table_of_contents || []).forEach(entry => { if (entry && entry.appears_in_document_order !== undefined) tocBySeq.set(entry.appears_in_document_order, entry); }));
  merged.table_of_contents = Array.from(tocBySeq.values()).sort((a, b) => a.appears_in_document_order - b.appears_in_document_order);
  merged.paragraph_coverage_ledger = [];
  parsedItems.forEach(item => (item.paragraph_coverage_ledger || []).forEach(row => merged.paragraph_coverage_ledger.push(row)));
  merged.language_pass = parsedItems.find(i => i.language_pass)?.language_pass || 'EN';
  const CHECK_ARRAY_NAMES = ['identity_checks','composition_checks','excipient_warning_checks','storage_checks','packaging_checks','safety_checks','dosage_checks','adverse_effect_checks','document_control_checks','arithmetic_checks','cross_document_mismatches','recommended_actions','reference_not_available','translation_consistency','inconclusive_resolutions'];
  CHECK_ARRAY_NAMES.forEach(arrName => { merged[arrName] = []; parsedItems.forEach(item => (item[arrName] || []).forEach(entry => merged[arrName].push(entry))); });
  merged.reviewer_remarks = [];
  parsedItems.forEach(item => (item.reviewer_remarks || []).forEach(r => merged.reviewer_remarks.push(r)));
  if (identityDisagreements.length) merged.reviewer_remarks.push(`MERGE WARNING: ${identityDisagreements.length} scalar field disagreement(s) — ` + identityDisagreements.map(d => `${d.field} (kept "${d.kept}", saw "${d.value}" in ${d.chunk})`).join('; '));
  return merged;
}
const CFG_PIL = {
  documentTypeLabel: 'Patient Information Leaflet', namedBucketMap: PIL_NAMED_BUCKET_MAP,
  statusField: 'status', statusVocab: PIL_STATUS_MAP,
  checkSources: ['identity_checks','composition_checks','excipient_warning_checks','storage_checks','packaging_checks','safety_checks','dosage_checks','adverse_effect_checks','document_control_checks']
    .map(a => ({ arrayPath: a, sectionName: a.replace(/_checks$/, '').replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase()) })),
  arithmeticSources: [{ arrayPath: 'arithmetic_checks', statusField: 'status' }], priorityField: 'deviation_level',
  knownArrays: ['identity_checks','composition_checks','excipient_warning_checks','storage_checks','packaging_checks','safety_checks','dosage_checks','adverse_effect_checks','document_control_checks','arithmetic_checks','cross_document_mismatches','recommended_actions','reference_not_available','translation_consistency','reviewer_remarks','documents_analyzed','table_of_contents','paragraph_coverage_ledger']
};
function assemblePIL(d, r) {
  return buildUniversalOutput(d, r, CFG_PIL, {
    translation_consistency_checks: d.translation_consistency || [],
    product_details: {
      product_name: d.product_name || 'N/A', generic_name: d.generic_name || 'N/A', dosage_form: d.dosage_form || 'N/A',
      route_of_administration: d.route_of_administration || 'N/A', manufacturer: d.manufacturer || 'N/A'
    }
  });
}

// ═══════════════════════════════════════════════════════════════════════
// DISPATCH — pick the PIL chunk shape from the first successfully-
// parsed chunk. Wrapped in try/catch: matches the production
// philosophy of the canonical parser (doc9) — NEVER throw and crash
// the n8n node. Internal fail-loud checks still run (unrecognized
// shapes, empty input) but any exception is converted into a
// `_parse_status: "FAILED"` object with the full canonical empty-
// report shape, so downstream Format Report/HTML nodes always
// receive something safely renderable instead of the workflow
// execution halting.
// ═══════════════════════════════════════════════════════════════════════
let finalOutput;
try {
  const rawItems = $input.all();
  let firstParsed = null;
  for (const it of rawItems) {
    const p = robustParse(rawTextOf(it));
    if (p) { firstParsed = p; break; }
  }
  if (!firstParsed) {
    throw new Error('Merge+Parse (PIL): received zero usable input items — check upstream AI Agent execution.');
  }

  if (Array.isArray(firstParsed.document_id_checks)) {
    // New-style prompt: already emits the final 6-bucket schema per
    // chunk — check this signature first, since it's the most
    // specific and takes priority over the legacy category-array shape.
    const merged = mergeUniversalChunked(rawItems);
    const report = buildReport(merged);
    finalOutput = { _parse_status: 'OK', document_type: merged.main_file_name || 'Patient Information Leaflet', ...report };
  } else if (Array.isArray(firstParsed.identity_checks)) {
    // Legacy pre-migration PIL shape — fallback only, see UNIVERSAL_CHUNKED above.
    const merged = mergePIL(rawItems);
    const engineResult = runCountingEngine(merged, CFG_PIL);
    finalOutput = assemblePIL(merged, engineResult);
  } else {
    throw new Error(
      'Merge+Parse (PIL): could not determine chunk shape. Recognized signatures: ' +
      'document_id_checks (already-universal chunk, updated PIL prompt), identity_checks (legacy PIL). ' +
      'First chunk keys seen: ' + Object.keys(firstParsed).join(', ')
    );
  }
} catch (e) {
  finalOutput = {
    _parse_status: 'FAILED',
    _parse_error: e.message,
    _raw_ai_output: '', // best-effort only; the raw text (if any) that triggered the failure isn't reliably capturable at every failure point
    ...emptyReport()
  };
}

return [{ json: finalOutput }];