---
'@pdfbastion/forms': patch
'pdfbastion': patch
---

Fix `flattenForm()` for fields whose appearance is not the size of the field, as some tools write them: they are drawn where readers show them.
