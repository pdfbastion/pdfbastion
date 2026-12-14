---
'@pdfbastion/core': patch
'pdfbastion': patch
---

Fix `repair()` as the last step: JavaScript is now removed from the saved file, as everywhere else, unless `keepJavaScript` is set.
