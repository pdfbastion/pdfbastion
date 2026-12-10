---
'@pdfbastion/core': patch
'pdfbastion': patch
---

Next.js (Turbopack) builds no longer fail with "Can't resolve <dynamic>" when the packages are
linked from a workspace rather than installed under `node_modules`: the Node worker URL is kept
out of bundlers' static analysis.
