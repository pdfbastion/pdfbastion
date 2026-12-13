---
'@pdfbastion/core': minor
'pdfbastion': minor
---

**Breaking, without an error:** `rotate` in `addText()` and `watermark()` now turns clockwise, as `rotate()` does for pages and as in CSS. Change the sign of the angles you pass: `rotate: 45` becomes `rotate: -45`. Watermarks without `rotate` look the same as before.
