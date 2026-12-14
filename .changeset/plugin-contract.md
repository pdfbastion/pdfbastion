---
'@pdfbastion/core': minor
'pdfbastion': minor
---

`use()` refuses an official plugin whose version is not the one of `@pdfbastion/core`, and says what to install. The mix used to fail later, with an error about PDFium.

**Breaking, types only:** the names that stood for nothing are gone: engines `'qpdf'`, `'image'` and `'js'` from `EngineId`, and `'qpdf.wasm'` from `WasmAsset`, which now lists the real files. The types to write a plugin stay `@beta`: they may change in any minor version, after 1.0 too.
