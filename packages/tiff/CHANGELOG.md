# @pdfbastion/tiff

## 1.4.0

### Minor Changes

- 09bcc46: PNG images without transparency are put in the PDF as they are in the file, after a check, instead of being decoded and compressed again. The pixels are the same. An A4 scan in black and white at 300 dpi takes a few milliseconds instead of half a second, and is about ten times smaller in the PDF.
- 1c6c6e8: TIFF files, with the new package `@pdfbastion/tiff`: after `use(tiffPlugin)`, `fromImages()` makes a page of each page of a scan or a fax. Operations that draw one image use the first page and give the warning `IMAGE_PAGES_IGNORED`. Plugins that read images may give several for one file, and operations read them with `readImages()`.

### Patch Changes

- Updated dependencies [75cb233]
- Updated dependencies [4125045]
- Updated dependencies [09bcc46]
- Updated dependencies [2f9abcc]
- Updated dependencies [1c6c6e8]
  - @pdfbastion/core@1.4.0
