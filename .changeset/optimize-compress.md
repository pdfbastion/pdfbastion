---
'@pdfbastion/optimize': minor
---

Add `optimizePlugin`, which implements `compress`: images re-encoded with MozJPEG and downsampled
by area averaging to the level's resolution (`light` 300 dpi, `balanced` 150 dpi, `strong` 96
dpi), unused objects dropped, object streams written.
