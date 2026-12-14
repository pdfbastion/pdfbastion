---
'@pdfbastion/core': minor
'pdfbastion': minor
---

`repair()` reads files cut before their catalog or the list of their pages, which many programs write last: they used to fail with `CORRUPT_FILE`. The pages are found one by one. Their order is then a guess, and the `REPAIR_INCOMPLETE` warning says to check it.
