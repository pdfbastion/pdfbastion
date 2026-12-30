---
'@pdfbastion/core': minor
'@pdfbastion/cli': minor
'pdfbastion': minor
---

`removeBlankPages()` removes the pages where nothing is seen, such as the empty backs of a scan: dust and the shadow of the edges of the sheet do not count, and a page in doubt is kept. `blankPages()` of an open document lists them first. In the command line: `pdfbastion remove-blank`, with `--list`.
