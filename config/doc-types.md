# Document types configured in `GPMI Review Type Config`

One Data Table row per document type. The main workflow's generic nodes load the row at run time and run its code with `new Function('$input', code)`.
Sizes are the length of each column in the production table (Dec 2026). Prompts are **not** published; see [`example-PIL/`](example-PIL/) for one complete row with the prompt replaced by a structured placeholder.

| docType | split code | system message (prompt) | parse + merge code | report code | HTML code |
|---|---:|---:|---:|---:|---:|
| `LITERATURE_REVIEW` | — | 45 kB | 14 kB | 4 kB | 17 kB |
| `INN_ATQ` | — | 55 kB | 16 kB | 6 kB | 29 kB |
| `PHYS_CHEM` | — | 67 kB | 24 kB | 10 kB | 32 kB |
| `SMPC` | 6 kB | 101 kB | 85 kB | 7 kB | 39 kB |
| `STORAGE` | — | 26 kB | 14 kB | — | — |
| `MSDS_FP` | 18 kB | 61 kB | 27 kB | — | — |
| `API_SUMMARY` | 7 kB | 71 kB | 24 kB | — | — |
| `CHEM_PROPERTIES` | — | 29 kB | 14 kB | 10 kB | 41 kB |
| `ORGANOLEPTIC` | — | 55 kB | 14 kB | — | — |
| `WS_MSDS` | — | 77 kB | 36 kB | — | — |
| `SPEC_FP` | 25 kB | 180 kB | 32 kB | — | — |
| `COA_FINISHED` | 12 kB | 130 kB | 24 kB | — | — |
| `COA_API` | 19 kB | 67 kB | 34 kB | — | — |
| `API_SPEC` | — | 174 kB | 33 kB | — | — |
| `QQ` | 10 kB | 90 kB | 25 kB | — | — |
| `FP_RELEASE` | 12 kB | 125 kB | 37 kB | — | — |
| `METHOD_ANALYSIS_API` | 8 kB | 71 kB | 33 kB | — | — |
| `PIL` | 49 kB | 146 kB | 47 kB | 10 kB | 41 kB |
| `METHOD_ANALYSIS_FP` | 18 kB | 120 kB | 39 kB | — | — |
| `PACKING_SPEC` | 7 kB | 57 kB | 85 kB | — | — |
| `COA_PACKING` | 14 kB | 107 kB | 88 kB | — | — |
| `FPMP` | 4 kB | 56 kB | 99 kB | — | — |
| `STABILITY_FP` | 55 kB | 195 kB | 93 kB | — | — |
| `STABILITY_API` | 15 kB | 73 kB | 87 kB | — | — |
| `AMV_ASSAY` | 3 kB | 65 kB | 87 kB | — | — |
| `EXCIPIENT_SPEC` | 16 kB | 92 kB | 101 kB | — | — |
| `AMV_STERILITY` | 52 kB | 115 kB | 105 kB | — | — |
| `AMV_REPORT_DISSOLUTION` | 46 kB | 82 kB | 105 kB | — | — |
| `COA_EXCIPIENTS` | 10 kB | 57 kB | 40 kB | — | — |
| `PHYS_CHEM_EXC` | 7 kB | 78 kB | 39 kB | — | — |
| `FP_INPROCESS` | 9 kB | 43 kB | 29 kB | — | — |
| `PDR` | 24 kB | 58 kB | 45 kB | — | — |
| `STABILITY_API_4B` | 15 kB | 70 kB | 87 kB | — | — |
| `STABILITY_FP_4B` | 55 kB | 190 kB | 93 kB | — | — |
| **Total (34 types)** | **0.52 MB** | **3.03 MB** | **1.75 MB** | **0.05 MB** | **0.20 MB** |

`—` means the column is empty and the shared default runs: no split = the document is reviewed in one call; no report/HTML code = the generic formatter in the workflow is used.
