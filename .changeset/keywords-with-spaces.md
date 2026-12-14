---
'@pdfbastion/core': minor
'pdfbastion': minor
---

`setMetadata({ keywords })` keeps keywords of several words apart: `['annual report', 'finance']` used to be read back as three keywords. They are now separated by commas in the file.
