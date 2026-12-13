---
'@pdfbastion/ocr': minor
'@pdfbastion/core': minor
---

Make scanned PDFs searchable: the new package `@pdfbastion/ocr` adds `pdf(scan).ocr({ language })`, which reads the words of scanned pages on the device and writes them as invisible text. It is not included in `pdfbastion`: register it with `use(ocrPlugin)`.
