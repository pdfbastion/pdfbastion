---
'@pdfbastion/core': minor
'@pdfbastion/cli': minor
'pdfbastion': minor
---

Warnings have an official list, like errors: `WARNING_CODES` and the type `WarningCode`, which `warning.code` now uses instead of `string`. A new warning, `JAVASCRIPT_REMOVED`, says when saving removed the JavaScript of a document, so a form that stops calculating is no longer a surprise. The documentation explains every error and every warning.
