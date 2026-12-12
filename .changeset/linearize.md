---
'@pdfbastion/core': minor
'@pdfbastion/cli': minor
---

Add `save({ linearize: true })`, which orders the file so that a reader can show its first page before
the rest is downloaded ("fast web view"). On the command line: `--linearize` on `merge`, `rotate`,
`redact` and `xfdf import`.
