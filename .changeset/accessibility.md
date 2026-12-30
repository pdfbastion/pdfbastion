---
'@pdfbastion/core': minor
'@pdfbastion/cli': minor
'pdfbastion': minor
---

`checkAccessibility()` reports what makes a PDF hard to read with a screen reader, as far as a program can tell: title, language, tags, texts of pictures, order of titles, headers of tables, descriptions of form fields and scanned pages. It is not a certificate. `setMetadata()` takes the `language` of the document, and `info()` gives it. In the command line: `pdfbastion accessibility`.
