---
'@pdfbastion/tiff': minor
'@pdfbastion/core': minor
'pdfbastion': minor
---

TIFF files, with the new package `@pdfbastion/tiff`: after `use(tiffPlugin)`, `fromImages()` makes a page of each page of a scan or a fax. Operations that draw one image use the first page and give the warning `IMAGE_PAGES_IGNORED`. Plugins that read images may give several for one file, and operations read them with `readImages()`.
