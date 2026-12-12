---
'pdfbastion': minor
'@pdfbastion/core': minor
'@pdfbastion/compare': minor
'@pdfbastion/cli': minor
---

Add `compare(before, after)` in the new package `@pdfbastion/compare`, included in `pdfbastion`: for
each page, the areas that look different with a picture of the changes, and the words added or
removed. Added and removed pages are found from their text. New command
`pdfbastion compare <before> <after> [-o <dir>]`.
