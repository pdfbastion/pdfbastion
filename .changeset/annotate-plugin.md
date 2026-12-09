---
'@pdfbastion/annotate': minor
---

Add `annotatePlugin`, which implements `addAnnotation` (highlight, underline, strikeout, note,
freeText, ink and stamp, with appearances drawn by the library), `removeAnnotations` (by page,
type or id; form fields kept, popups removed with their annotation) and `flattenAnnotations`
(appearances drawn into the pages; form fields and links kept).
