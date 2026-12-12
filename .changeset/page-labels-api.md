---
'@pdfbastion/core': minor
'@pdfbastion/cli': minor
---

Add `setPageLabels(ranges)`, which sets the page numbers readers show next to the pages (i, ii, 1, 2,
A-1), and `doc.pageLabels()`, which reads them. `pdfbastion info` shows them when they differ from
1, 2, 3…
