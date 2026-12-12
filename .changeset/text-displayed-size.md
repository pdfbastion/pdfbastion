---
'pdfbastion': patch
'@pdfbastion/core': patch
---

`fontSize` in `toText({ withPositions: true })` is now the size as displayed, in points. It was the
raw size in the PDF's font operator, which ignores the scale of the text: a size of 1 scaled 12
times gave 1 and now gives 12, a flipped size of -12 gave -12 and now gives 12, and a size of 24
scaled by half gave 24 and now gives 12. Text without such a scale keeps the same value. Lines of
text drawn with a size of 1 or a negative size are no longer split into several runs.
