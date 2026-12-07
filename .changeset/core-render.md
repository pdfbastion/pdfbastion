---
'@pdfbastion/core': minor
---

Render pages to PNG, JPEG or WebP with `toImages({ pages, format, dpi, quality, background })`,
on the PDFium engine loaded lazily from WASM, and create PDFs from JPEG, PNG and WebP images with
`fromImages(images, { pageSize, orientation, margin, fit })` (JPEG EXIF orientation applied, JPEG
bytes embedded as they are). The WASM files ship in `dist/wasm/` and can be self-hosted with
`configure({ wasm: { baseUrl } })` or located with `wasm.resolve`, also from workers. Adds
`fromImages` to `OperationArgs`, and `EngineAdapter.create()` and `OperationContext.readInput()`
to the beta plugin API.
