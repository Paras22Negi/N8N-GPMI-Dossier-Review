// n8n Code node: "Split (generic)"
// ── CHANNEL SEPARATION ──────────────────────────────────────────
// The code body stored in the data table runs as if it were pasted
// directly into this node: its $input is the document data and nothing
// but the document data. Config (splitCode/systemMessage/parserMergeCode/
// formatReportCode/formatHtmlCode) is read HERE, used HERE, and never
// crosses into the sandbox — so no config field can ever be mistaken
// for document content. Both channels are read from their own source
// node rather than from Merge Config's flattened item, which is what
// makes this generic across every docType.

// ── DEFENSIVE DECODE ──────────────────────────────────────────
// Code pasted into the data table (via the config-editor form, or the
// native data-table grid) sometimes arrives HTML-entity-encoded if it
// was copied from a rich-text source: "=>" becomes "=&gt;", "<" becomes
// "&lt;", etc. That's invalid JS and throws inside new Function() below.
// splitCode never legitimately needs to contain literal HTML entities,
// so decoding unconditionally is safe.
function decodeHtmlEntities(str) {
  if (typeof str !== 'string') return str;
  return str
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#0*39;|&apos;/g, "'")
    .replace(/&amp;/g, '&'); // must run last
}

// ── SUPPLEMENTARY REGULATORY GUIDANCE (RTCA 11.03.47:07 & USP <905>) ──────────────────
// Additive only, gated purely by docType. Every docType NOT in this list
// gets back exactly the same items this node has always produced — no
// change to userMessage, no new fields. COA_FINISHED (COA for FP), SPEC_FP
// (FP Specification), METHOD_ANALYSIS_FP (FP MOA), and FP_RELEASE
// (Finished Product Release) get the block below appended to their userMessage.
const RTCA_APPLICABLE_DOCTYPES = ['COA_FINISHED', 'SPEC_FP', 'METHOD_ANALYSIS_FP', 'FP_RELEASE'];

const RTCA_GUIDANCE_BLOCK = `=== READ THIS FIRST, BEFORE THE DOCUMENT BELOW — RTCA 11.03.47:07 & USP <905> REGULATORY GUIDANCE ===
This block is placed at the very start of your input on purpose: check the primary document
against it FIRST, before or alongside your other checks — do not leave it for last and do not
treat it as a low-priority addendum. It supplements your system instructions; it never overrides,
removes, or downgrades any check or rule your system instructions already define.
Sources: 
1. RTCA 11.03.47:07 "Pharmaceutical Products. Medicines for Human Use. Quality Verification"
   (Central American Technical Regulation — MINECO / CONACYT / MIFIC / SIC / MEIC).
2. USP <905> "Uniformity of Dosage Units" (Harmonized with Ph. Eur. 2.9.40 / JP 6.02).

RTCA 11.03.47:07 §5.2 / Table No. 1 fixes the MINIMUM physical, chemical, and microbiological tests
required per pharmaceutical form ("when applicable, according to the individual specifications of
each product as specified in official pharmacopeias... or as declared by the manufacturer or
registration holder"). Table No. 1, by pharmaceutical form:
- Tablets (coated or uncoated): Organoleptic characteristics; Average weight; Friability; Breaking
  strength; Disintegration; Water content; Identification of the active ingredient(s); Uniformity of
  Dosage Units (Weight Variation and Content Uniformity); Assay/Potency/Concentration; Dissolution;
  Impurities (degradation products or related substances); Microbial count.
- Hard and Soft Gelatin Capsules: Organoleptic characteristics (capsule and content); Average weight;
  Disintegration; Water content; Identification of the active ingredient(s); Uniformity of Dosage
  Units; Assay/Potency/Concentration; Dissolution; Impurities; Microbial count.
- Solutions and Emulsions (oral & topical): Organoleptic characteristics; Delivered volume; pH;
  Relative density/specific weight; Viscosity; Alcohol content; Identification of the active
  ingredient(s); Uniformity of dosage units; Assay/Potency/Concentration; Impurities; Microbial count.
- Suspensions (oral & topical): Organoleptic characteristics; Delivered volume; pH; Relative
  density/specific weight; Viscosity; Identification of the active ingredient(s); Uniformity of
  dosage units; Assay/Potency/Concentration; Dissolution; Impurities; Microbial count.
- Injectable, Ophthalmic, and Otic Solutions/Emulsions/Suspensions (Sterile): Organoleptic
  characteristics; Volume in container; pH; Identification of the active ingredient(s);
  Assay/Potency/Concentration; Impurities; Uniformity of dosage units; Sterility; Bacterial
  endotoxins (injectables only).
- Powders and Granules (oral & topical): Organoleptic characteristics (before/after reconstitution);
  Water content; Reconstitution time; Uniformity of dosage units; Minimum filling/Delivered volume;
  Weight variation; pH; Identification of the active ingredient(s); Assay/Potency/Concentration;
  Impurities; Microbial count.
- Powders for Reconstitution (Injectable): Organoleptic characteristics (before/after
  reconstitution); Water content; Reconstitution time; pH; Visible particles; Volume in container;
  Identification of the active ingredient(s); Assay/Potency/Concentration; Impurities; Sterility;
  Bacterial endotoxins.
- Creams, Ointments, Pastes, and Gels (Topical): Organoleptic characteristics; Minimum filling; pH;
  Identification of the active ingredient(s); Assay/Potency/Concentration; Impurities; Microbial
  count.
- Creams, Ointments, and Gels (Ophthalmic): Organoleptic characteristics; Minimum filling; pH; Water
  content; Identification of the active ingredient(s); Assay/Potency/Concentration; Impurities;
  Metallic particles; Sterility.
- Suppositories (rectal, urethral, vaginal) & Vaginal Tablets/Capsules: Organoleptic
  characteristics; Average weight; Disintegration; Melting time; Identification of the active
  ingredient(s); Uniformity of Dosage Units; Assay/Potency/Concentration; Dissolution; Impurities;
  Microbial count.
- Aerosols, Sprays, and Inhalers: Organoleptic characteristics; Minimum filling; Total number of
  sprays per container; pH; Identification of the active ingredient(s); Assay/Potency/Concentration;
  Uniformity of delivered dose; Impurities; Spray velocity; Leak test (metering valve); Quantity
  dispensed (continuous spray valve); Pressure test (continuous spray valve); Microbial count.
- Transdermal Systems and Adhesive Patches: Organoleptic characteristics; Average weight;
  Identification of the active ingredient(s); Assay/Potency/Concentration; Uniformity of Dosage
  Units; Drug release (Dissolution for transdermal systems); Impurities; Microbial count.
- Implants: Organoleptic characteristics; Average weight; Uniformity of dosage units; Identification
  of the active ingredient(s); Assay/Potency/Concentration; Impurities; Sterility.

── USP <905> UNIFORMITY OF DOSAGE UNITS MANDATORY METHOD SELECTION CRITERIA ──
When evaluating Uniformity of Dosage Units for Oral Solids and applicable forms, verify the
method assignment against USP <905> Table 1 rules:
1. METHOD ELIGIBILITY:
   - Weight Variation (WV) is PERMISSIBLE ONLY IF:
     * Uncoated tablets or Film-coated tablets contain >= 25 mg of the drug substance AND the drug
       substance comprises >= 25% by weight of the dosage unit.
     * Hard capsules contain >= 25 mg of the drug substance AND the drug substance comprises >= 25%
       by weight of the capsule content.
     * Solids in single-unit containers: single component, or freeze-dried from true solution.
     * Soft capsules containing solutions.
   - Content Uniformity (CU) is MANDATORY in ALL other cases, specifically:
     * Active dose is < 25 mg OR active substance ratio is < 25% by weight of the unit/contents.
     * Coated tablets other than film-coated (e.g., sugar-coated tablets require CU regardless of dose).
     * Soft capsules containing suspensions, emulsions, or gels.
     * Solids in single-unit containers with multiple components (not freeze-dried from true solution).
   - If a product qualifies for Weight Variation, Content Uniformity is always an acceptable alternative.
     However, if a product requires Content Uniformity (<25 mg or <25%), Weight Variation is a non-compliance.
2. ACCEPTANCE CRITERIA:
   - Stage 1 (n=10): Acceptance Value (AV) <= L1 (L1 = 15.0 unless otherwise specified).
   - Stage 2 (n=30 total): AV <= L1 (15.0), AND no individual unit result is outside [1 - (0.01)(L2)]M to
     [1 + (0.01)(L2)]M (L2 = 25.0 unless otherwise specified).

HOW TO APPLY THIS (do this check FIRST, then read and evaluate the document below against every
other instruction already given — this never replaces or skips any of those existing checks):
1. Identify the pharmaceutical form and active substance dose/ratio. Match the row above by
   substance, not by exact label text (e.g., "film-coated tablet" matches "Tablets (coated or uncoated)").
2. For each test listed in that row, check IN MEANING whether the primary document already states
   that test. Under Uniformity of Dosage Units, cross-reference whether CU or WV is selected and audit
   whether WV was inappropriately used when CU was required per USP <905> Table 1 thresholds (<25mg or <25%).
3. Do not create a duplicate check for a test this prompt already covers under its own id — instead,
   in that existing check's "reason" field, add one sentence noting RTCA 11.03.47:07 Table 1 mandates
   this test and (if applicable) USP <905> defines the CU/WV testing method. Set "public_source" to
   "RTCA 11.03.47:07 Table 1 / USP <905>" and "public_data" to the matching test requirements.
4. If a test RTCA Table 1 mandates is completely missing from the document, add ONE new entry to
   the check array under bucket mapping prefixed "RTCA" (e.g. "RTCA_UDU"), set status to the schema's
   convention for "required but absent", cite RTCA 11.03.47:07 Table 1 and USP <905> in the reason,
   and add a matching recommended action.
5. Do NOT add an entry for this guidance to "documents_analyzed". Add a sentence to "reviewer_remarks"
   noting the dossier was checked against RTCA 11.03.47:07 Table 1 and USP <905> dosage uniformity standards.
=== END RTCA GUIDANCE — THE DOCUMENT TO AUDIT FOLLOWS BELOW ===

`;

function attachRtcaGuidance(items, docType) {
  if (!RTCA_APPLICABLE_DOCTYPES.includes(docType)) return items;
  return items.map((it) => {
    if (!it || !it.json || typeof it.json.userMessage !== 'string' || !it.json.userMessage.trim()) {
      return it;
    }
    return {
      json: {
        ...it.json,
        // Prepended, not appended: on large FP dossiers userMessage can run past
        // 600K characters. Putting it first ensures the model processes these
        // criteria before evaluating the bulk dossier payload.
        userMessage: RTCA_GUIDANCE_BLOCK + it.json.userMessage,
        _rtcaGuidanceAttached: true,
      },
    };
  });
}

// ── GPMI TRADE CODE DATA (Zoho CRM trade/branded-product lookup) ─────────────
// Additive only, gated purely by docType (PIL and COA_FINISHED — see TRADE_CODE_DOCTYPES). Forwarded from the GPMI
// Gate webhook's own gpmi_trade_code_data array (added to every pipeline's
// payload in "Build Pipeline Items") — one
// row per branded/trade-name variant of this generic (country, pack, shelf
// life, approval status, etc.). See Patient_Information_Leaflet.md's "GPMI
// Trade Code Data — Record Data Cross-Check" section for how the AI is
// expected to use this block for PIL; for COA_FINISHED the block is the webhook's
// PACK LIST used by the A14 Pack Coverage check.
const TRADE_CODE_DOCTYPES = ['PIL', 'COA_FINISHED'];

function formatTradeCodeRow(row) {
  const fields = [
    ['trade_code', row.trade_code],
    ['trade_product_name', row.trade_product_name],
    ['trade_country', row.trade_country],
    ['trade_package', row.trade_package],
    ['trade_pack_type', row.trade_pack_type],
    ['trade_stacking', row.trade_stacking],
    ['trade_presentation', row.trade_presentation],
    ['trade_shelf_life_months', row.trade_shelf_life_months],
    ['trade_approval_status', row.trade_approval_status],
    ['trade_item_type', row.trade_item_type],
    ['trade_item_sub_type', row.trade_item_sub_type],
    ['trade_dosage_form', row.trade_dosage_form],
  ];
  return fields
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => k + ': ' + v)
    .join(' | ');
}

function attachTradeCodeData(items, docType) {
  if (!TRADE_CODE_DOCTYPES.includes(docType)) return items;
  let tradeCodeData;
  try {
    tradeCodeData = $('Normalize Incoming Payload').first().json.body.gpmi_trade_code_data;
  } catch (e) {
    return items; // Webhook node unreachable for some reason — never fail the run over this
  }
  if (!Array.isArray(tradeCodeData) || tradeCodeData.length === 0) return items;

  const rows = tradeCodeData.map((row, i) => 'Row ' + (i + 1) + ': ' + formatTradeCodeRow(row)).join('\n');
  const block = [
    '=== GPMI TRADE CODE DATA (from GPMI Gate webhook — Zoho CRM trade/branded-product lookup) ===',
    'This block lists every branded/trade-name variant this product\'s generic is registered under',
    '(one row per market/pack combination). See the "GPMI Trade Code Data — Record Data Cross-Check"',
    'section of your system instructions for exactly how to use it — select the row(s) consistent',
    'with what THIS Test Document actually declares before treating a value as corroborating evidence.',
    rows,
    '=== END GPMI TRADE CODE DATA — THE DOCUMENT TO AUDIT FOLLOWS BELOW ===',
    '',
    ''
  ].join('\n');

  return items.map((it) => {
    if (!it || !it.json || typeof it.json.userMessage !== 'string' || !it.json.userMessage.trim()) {
      return it;
    }
    return {
      json: {
        ...it.json,
        userMessage: block + it.json.userMessage,
        _tradeCodeDataAttached: true,
      },
    };
  });
}

// ── RAW IMAGE PASSTHROUGH (all docTypes) ─────────────────────────────
// Images whose vision analysis failed stay in the text as [IMAGE:imgId=N] or
// [IMAGE:imgId=N:NO_ANALYSIS]. For every chunk that still contains such a token,
// attach the matching raw image(s) as binary so the AI agent node passes them to
// the (vision-capable) chat model together with the chunk text. Chunks without
// those tokens are returned untouched.
const MAX_IMAGES_PER_CHUNK = 10;
// KILL SWITCH: raw images are NOT attached for now (blank/empty model answers were frequent on chunks carrying images). Set to true to
// attach the primary document's own body images again (needs a vision-capable model on the agents).
const ATTACH_RAW_IMAGES = false;
function attachUnanalysedImages(items) {
  if (!ATTACH_RAW_IMAGES) return items;
  let imgItems = [];
  try {
    imgItems = $('Extract & Prepare').all().filter(
      (i) => i.json && i.json._type === 'docx_image' && i.binary && i.binary.image
    );
  } catch (e) {
    return items; // never fail the run over images
  }
  if (!imgItems.length) return items;
  const byId = {};
  imgItems.forEach((i) => { byId[i.json.imgId] = i; });
  // Size estimate from the base64 payload (0 when the data is only a stored reference).
  const sizeOf = (n) => {
    const d = byId[n].binary.image && byId[n].binary.image.data;
    return (typeof d === 'string' && d !== 'filesystem-v2') ? d.length : 0;
  };
  return items.map((it) => {
    const msg = it && it.json && typeof it.json.userMessage === 'string' ? it.json.userMessage : '';
    if (!msg) return it;
    const lines = msg.split('\n');
    const info = {}; // imgId -> { signature }
    msg.replace(/\[IMAGE:imgId=(\d+)(?::NO_ANALYSIS)?\]/g, (m, id) => {
      const n = parseInt(id, 10);
      // ONLY the primary document's own images (docId 1): the reference documents' images are never attached.
      if (byId[n] && byId[n].json.docId === 1 && !info[n]) info[n] = { signature: false };
      return m;
    });
    const ids = Object.keys(info).map((x) => parseInt(x, 10));
    if (!ids.length) return it;
    // A token on a signature / approval-block line is the lowest priority.
    lines.forEach((ln) => {
      const mm = ln.match(/\[IMAGE:imgId=(\d+)(?::NO_ANALYSIS)?\]/g);
      if (!mm) return;
      if (/\bSign\b|Signature|Prepared by|Checked by|Approved by|Analysed by|Analyzed by/i.test(ln)) {
        mm.forEach((t) => { const n = parseInt(t.match(/imgId=(\d+)/)[1], 10); if (info[n]) info[n].signature = true; });
      }
    });
    // Priority: the primary document's own images first, then non-signature images (larger first,
    // figures and tables are bigger than logos), then signature images, then by id for stability.
    const rank = (n) => [
      (byId[n].json.docId === 1 ? 0 : 1),
      (info[n].signature ? 1 : 0),
      -sizeOf(n),
      n,
    ];
    ids.sort((x, y) => {
      const rx = rank(x), ry = rank(y);
      for (let k = 0; k < rx.length; k++) { if (rx[k] !== ry[k]) return rx[k] - ry[k]; }
      return 0;
    });
    const use = ids.slice(0, MAX_IMAGES_PER_CHUNK);
    const binary = {};
    use.forEach((n) => { binary['img_' + n] = byId[n].binary.image; });
    const note =
      '\n\n=== ATTACHED IMAGES (the automatic image analysis was unavailable for these) ===\n' +
      'The images attached to this message, in order, are imgId ' + use.join(', ') + '. ' +
      'Each one is the picture at the matching [IMAGE:imgId=N] position in the document text above: ' +
      'read it (values, tables, structures, signatures, stamps) and treat what it shows as part of that document; do not ignore it.\n' +
      (ids.length > use.length ? ('(' + (ids.length - use.length) + ' further image(s) in this text could not be attached.)\n') : '') +
      '=== END ATTACHED IMAGES ===\n';
    return { ...it, json: { ...it.json, userMessage: msg + note, _attachedImageIds: use }, binary };
  });
}

const docType   = $('Extract docType').first().json.docType || '';
const codeStr   = decodeHtmlEntities($('Get type config').first().json.splitCode);
const docItems  = $('Extract docType').all().map(it => ({ json: it.json }));

// No split code for this docType → carry the document data forward
// unchanged, one item, no chunking.
if (!codeStr || codeStr.trim() === '') return attachUnanalysedImages(attachTradeCodeData(attachRtcaGuidance(docItems, docType), docType));

// Stand-in for $input exposing ONLY the document data.
const shim = {
  all:   () => docItems,
  first: () => docItems[0],
  last:  () => docItems[docItems.length - 1],
  item:  docItems[0],
};

try {
  const fn = new Function('$input', codeStr);
  const result = fn(shim);

  const items = Array.isArray(result)
    ? result
    : (result && typeof result === 'object' && 'json' in result)
      ? [result]
      : null;

  if (!items) {
    throw new Error('Split code returned neither an array nor a single item, got ' + typeof result);
  }

  // ── PROMPT GUARD (dynamic-code path only) ─────────────────────────
  const usable = items.filter(
    i => typeof i?.json?.userMessage === 'string' && i.json.userMessage.trim() !== ''
  );

  if (!usable.length) {
    throw new Error(
      'Split code returned ' + items.length + ' item(s) but none carry a non-empty userMessage'
    );
  }

  return attachUnanalysedImages(attachTradeCodeData(attachRtcaGuidance(usable, docType), docType));
} catch (e) {
  return [{ json: { ...docItems[0].json, _splitError: e.message } }];
}

