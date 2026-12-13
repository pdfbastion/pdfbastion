---
'@pdfbastion/core': patch
'@pdfbastion/secure': patch
---

Security: `redact({ text })` and `redact({ detect })` cover the words of scans read by OCR. Software
such as Tesseract puts invisible text over the picture of a page, in a font without shapes: the
text was removed, but only a thin line was drawn over the picture, where the words could still be
read. Redact again, from the original, the scans redacted by text with an earlier version. The boxes
of `search()`, `findPersonalData()` and `toText({ withPositions: true })` are now as high as the
line for such text.
