---
'@pdfbastion/core': patch
---

Read the title, author and other metadata of encrypted files that use cross-reference streams, such
as those `protect()` writes. `info()` did not show them, and `unlock()` lost them.
