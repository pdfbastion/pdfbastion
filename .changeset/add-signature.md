---
'pdfbastion': minor
'@pdfbastion/core': minor
'@pdfbastion/secure': minor
'@pdfbastion/cli': minor
---

`addSignature()` signs a PDF with a certificate, in the PAdES format. The signer is a `.p12` or `.pfx` file with its password, or a function that asks a card or a signing service. It signs an empty field of the document or a new one, with or without a name or an image on the page, and keeps the signatures the file already has.

On the command line: `pdfbastion sign contract.pdf --p12 ann.p12 -o signed.pdf`.

A new error code, `SIGNER_FAILED`, says that the function of the signer failed.
