---
'pdfbastion': patch
'@pdfbastion/core': patch
---

Font files that cannot be reduced to the characters used, such as the Courier New of macOS, are embedded whole. `addText({ font: { file } })` used to fail with `INTERNAL`.
