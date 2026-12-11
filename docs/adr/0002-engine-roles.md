# 0002. Engine roles

- Status: **Accepted** (2026-12-07)
- Issue: #5 · Evidence: [docs/engines.md](../engines.md) (step 3 spikes)

## Context

Spec §6–8 planned qpdf WASM for encryption, repair and linearization inside `@pdfbastion/secure`. The step 3 spikes show that pdf-lib and PDFium both encrypt with AES-256 (R6) and unlock with a known password, and that this qpdf WASM build cannot repair damaged files while PDFium can. qpdf weighs 441 KB gzip.

## Decision

| Operation                                                               | Engine                                                         |
| ----------------------------------------------------------------------- | -------------------------------------------------------------- |
| Simple page operations, metadata, forms fill, content, incremental save | pdf-lib                                                        |
| Render, text, search, **true redaction**, **repair** (open + save)      | PDFium                                                         |
| `protect` (encrypt)                                                     | pdf-lib                                                        |
| `unlock`                                                                | the engine that already holds the document (pdf-lib or PDFium) |
| `linearize`, object-stream optimization                                 | qpdf                                                           |

**qpdf moves from `@pdfbastion/secure` to `@pdfbastion/optimize`.** `@pdfbastion/secure` has no qpdf adapter and no qpdf WASM.

## Consequences

- Protecting or unlocking a PDF loads no WASM at all when the document is on pdf-lib.
- Users who never optimize never download qpdf.
- Merging documents with forms needs our own AcroForm merge (neither engine does it).
- If a future qpdf build repairs files, it may become a fallback for `repair`, as a later ADR.
