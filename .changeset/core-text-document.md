---
'@pdfbastion/core': minor
---

Add `toText()` (plain text, or runs with boxes in displayed-page coordinates) and `repair()`, both
on PDFium, and `openDocument()`: pages with `render()` and `text()`, `search()`, form fields and
values, annotations, attachments, bookmarks and info, in a worker of its own until `close()`. The
JPEG decoder (`mozjpeg_dec.wasm`) is now shipped in `dist/wasm/`.
