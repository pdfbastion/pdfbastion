---
'@pdfbastion/core': patch
'@pdfbastion/secure': patch
'pdfbastion': patch
---

Files whose list of pages is damaged, but that still open:

- `verifySignatures()` checks their signatures instead of failing with `INTERNAL`. The report has no `page` then.
- The other functions fail with `CORRUPT_FILE` instead of `INTERNAL`, and the message names `repair()`.
- `repair()` rebuilds the list, with the `REPAIR_INCOMPLETE` warning.
