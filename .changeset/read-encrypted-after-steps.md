---
'@pdfbastion/core': minor
'pdfbastion': minor
---

An encrypted file can be read after other steps: `pdf(file, { password }).rotate({ degrees: 90 }).toText()` no longer asks for `unlock()`, as no PDF is given back. The same goes for `toImages()`, `extractImages()` and `info()`. Saving still needs `unlock()` or `protect()`.
