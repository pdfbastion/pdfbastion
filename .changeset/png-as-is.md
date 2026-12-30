---
'@pdfbastion/core': minor
'@pdfbastion/tiff': minor
'pdfbastion': minor
---

PNG images without transparency are put in the PDF as they are in the file, after a check, instead of being decoded and compressed again. The pixels are the same. An A4 scan in black and white at 300 dpi takes a few milliseconds instead of half a second, and is about ten times smaller in the PDF.
