---
'@pdfbastion/core': minor
'pdfbastion': minor
---

`configure()` gives a default back for a setting that is explicitly `undefined`: `configure({ limits: { timeoutMs: undefined } })` removes a timeout. It used to be ignored.
