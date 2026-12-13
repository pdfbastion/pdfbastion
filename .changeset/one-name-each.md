---
'@pdfbastion/core': minor
'@pdfbastion/forms': minor
'@pdfbastion/annotate': minor
'@pdfbastion/secure': minor
'@pdfbastion/compare': minor
'@pdfbastion/cli': minor
'pdfbastion': minor
---

**Breaking:** one name for each thing in the API.

- Areas of a page are `area` and `areas` everywhere: `redact({ areas: [{ page, area }] })` (was `rect`), form fields and annotations that are read (was `rect`), text runs (was `box`), search and personal data hits (was `boxes`), and `compare()` results (was `regions`, also in `pdfbastion compare --json`).
- `extract(pages)` is now `extractPages(pages)`.
- `addAnnotation(a, b)` and `addFormField(a, b)` are now `addAnnotations([a, b])` and `addFormFields([a, b])`.
- `pageNumbers({ startAt })` is now `start`, `sanitize({ embeddedFiles })` is now `attachments`, and `signVisual({ page })` is now `pages`, which takes any page selection.
- An open document is read with `doc.formFields()`, `doc.formValues()`, `doc.annotations({ pages })`, `doc.attachments()` and `doc.attachment(name)`. All its methods accept `signal`. `onProgress` and `onWarning`, which they never called, are no longer accepted.
- The error `FIELD_EXISTS` is now `FORM_FIELD_EXISTS`, and the type `PiiDetector` is now `PersonalDataType`.
