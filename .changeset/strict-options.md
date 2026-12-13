---
'@pdfbastion/core': minor
'@pdfbastion/forms': minor
'@pdfbastion/annotate': minor
'@pdfbastion/secure': minor
'@pdfbastion/optimize': minor
'@pdfbastion/compare': minor
'@pdfbastion/ocr': minor
'pdfbastion': minor
---

**Breaking:** stricter options and clearer errors.

- Unknown options are refused with `INVALID_ARGUMENT` everywhere, as operations already did: `save()`, `saveAll()`, `toImages()`, `toText()`, `extractImages()`, `info()`, `pdf()`, `openDocument()` and its methods, `runRecipe()`, `compare()`, `verifySignatures()` and `exportXfdf()`. `save({ incremantal: true })` used to ignore the mistake.
- Saving an encrypted file without `unlock()` or `protect()` fails with `ENCRYPTION_CHOICE_REQUIRED` instead of `INVALID_ARGUMENT`.
- A wrong option of `toImages()` and the other methods, and `protect()`, `redact()` or `sanitize()` where they cannot apply, fail with `INVALID_ARGUMENT` instead of `INVALID_RECIPE`, which is now only for recipes that cannot be read.
- `redact()` with an area on a page that does not exist fails with `PAGE_OUT_OF_RANGE`, like every other operation, instead of `INVALID_ARGUMENT`.
- Messages name the option and say what it must be: `"degrees" must be 90, 180, 270, -90, -180 or -270`, `unknown option "page"`, where they used to say `Invalid input`.
