---
'@pdfbastion/core': minor
'pdfbastion': minor
---

`repair()` reads files cut before their end, for example by an interrupted download: it used to fail with `CORRUPT_FILE`. It keeps the pages that are left and gives the new `REPAIR_INCOMPLETE` warning, which says how many. An encrypted file that was cut is still refused, since what is left cannot be decrypted.
