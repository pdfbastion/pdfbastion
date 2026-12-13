# @pdfbastion/ocr

## 0.4.0

### Minor Changes

- 04b2f8c: Make scanned PDFs searchable: the new package `@pdfbastion/ocr` adds `pdf(scan).ocr({ language })`, which reads the words of scanned pages on the device and writes them as invisible text. It is not included in `pdfbastion`: register it with `use(ocrPlugin)`.

### Patch Changes

- Updated dependencies [04b2f8c]
  - @pdfbastion/core@0.4.0
