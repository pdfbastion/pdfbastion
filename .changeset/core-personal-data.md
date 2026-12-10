---
'@pdfbastion/core': minor
---

Add personal-data detectors (email, phone, IBAN, card, NIR, SIRET, SIREN, date of birth after a
label) for `redact({ detect })`, and `PdfDocument.findPersonalData(detectors)` to list them with
their boxes before redacting.
