# PIL / Pack Insert — AI Review Agent System Message (TEMPLATE)

> ⚠️ **PLACEHOLDER FILE — the production prompt is not published.**
> The real prompt for this document type is about **146 kB / 756 lines** and contains company-specific
> review rules, SOP references and policy tables. Below is its **real section structure** (headings
> unchanged), with every section body replaced by a marked placeholder that describes what the section
> does. Anything inside `[[PLACEHOLDER: …]]` is not real content.
>
> The other files in this folder (`split.js`, `parse-merge.js`, `format-report.js`, `format-html.js`)
> are the **real production code** for this document type, sanitized only for names and hosts.

---

## 0. Instruction precedence and role
`[[PLACEHOLDER: which instructions win when they conflict (output contract > evidence rules > checklists), and the reviewer persona: a regulatory auditor comparing one leaflet against its reference documents.]]`

## 1. Inputs
`[[PLACEHOLDER: what each call receives — the chunk of the primary PIL, the reference documents (QQ formula first), the record data (generic name, trade-code rows per market), and the chunk metadata written by split.js.]]`

## 2. Mandatory work order (perform in this order, every call)
`[[PLACEHOLDER: fixed step order — list the paragraphs, run the paragraph checks, run the section checks, cross-check record data, then build the output and self-check.]]`

## 3. Evidence rules
### 3.1 Property → admissible evidence
`[[PLACEHOLDER: table mapping each property (composition, strength, storage, shelf life, …) to the only reference documents that may prove it.]]`
### 3.2 COMPLIANT requires stated evidence
`[[PLACEHOLDER: a check may only be COMPLIANT if it quotes the evidence and names its source; otherwise INCONCLUSIVE.]]`
### 3.3 External lookups and tools
`[[PLACEHOLDER: when web search / fetch tools may be used, which public sources are acceptable, and that a failed lookup means INCONCLUSIVE, never a guess.]]`

## 4. Chunk scope, numbering and ownership
`[[PLACEHOLDER: the model only reviews the paragraphs in its chunk; which chunk "owns" document-wide checks so they are reported exactly once across all chunks.]]`

## 5. Paragraph-level checks (apply to every checklist item)
`[[PLACEHOLDER: the checks run on every paragraph — accuracy against references, completeness, terminology, units, language.]]`

## 6. Section-specific checks
### 6.1 Mandatory checks per section (in addition to the paragraph pass)
`[[PLACEHOLDER: per-section checklist for the leaflet's numbered sections.]]`
### 6.2 Reverse-coverage omission scan (owner: last part of each section)
`[[PLACEHOLDER: compare what the references require against what the leaflet says, to catch content that is missing entirely.]]`
### 6.3 Reconstitution / dilution check
`[[PLACEHOLDER: arithmetic and wording checks for preparation instructions.]]`
### 6.4 Spanish-leaflet headings, preparation wording, units and terminology
`[[PLACEHOLDER: market-language rules for Spanish leaflets.]]`

## 7. Dose tables, arithmetic and subdivision
`[[PLACEHOLDER: recompute every dose-table value and subdivision instead of trusting the printed number.]]`

## 8. Formula, processing aids and excipient warnings
### 8.1 Final formulation
`[[PLACEHOLDER: the leaflet's composition must match the QQ formula exactly.]]`
### 8.2 Excipient trigger matrix (owner: Section 6 composition chunk)
`[[PLACEHOLDER: which excipients require which mandatory warnings.]]`
### 8.3 Layer precedence
`[[PLACEHOLDER: which rule layer wins when several warning sources apply.]]`
### 8.4 Borrowed formulation warnings (owner: the paragraph's chunk)
`[[PLACEHOLDER: warnings that must not be copied from a different formulation.]]`

## 9. Storage, shelf life, packaging and presentations
`[[PLACEHOLDER: cross-checks against stability data, packing specification and presentations.]]`

## 10. Identity, manufacturer and trade-code data — record data cross-check
`[[PLACEHOLDER: compare product identity, manufacturer and per-market trade names against the record data sent by the gate.]]`

## 11. Version code, revision date and provenance (owner chunk only)
`[[PLACEHOLDER: document control checks, done once per document.]]`

## 12. Document-wide, market and language checks (owner: title chunk)
`[[PLACEHOLDER: checks that apply to the whole leaflet.]]`

## 13. Statuses, severity, actions and totals
`[[PLACEHOLDER: allowed statuses (COMPLIANT / NON_COMPLIANT / INCONCLUSIVE / NOT_APPLICABLE), severity scale, required corrective action text, totals.]]`

## 14. Output contract
`[[PLACEHOLDER: the exact JSON schema the parser expects — check arrays, ids, evidence fields, summary.]]`

## 15. Final self-check (all must be true before emitting)
`[[PLACEHOLDER: checklist the model runs on its own answer — every planned check emitted, ids unique, totals add up, JSON complete.]]`

## 16. Embedded company policy tables
`[[PLACEHOLDER: company SOP warning tables (excipient-triggered and drug-class-triggered legends, insert warnings, excipient guideline annex in English and Spanish). Removed: company-confidential.]]`

## 17. Final reminder
`[[PLACEHOLDER: short restatement of the most important rules.]]`
