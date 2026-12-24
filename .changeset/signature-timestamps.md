---
'@pdfbastion/core': minor
'@pdfbastion/secure': minor
'@pdfbastion/cli': minor
'pdfbastion': minor
---

Signatures can hold the date of a timestamp authority (PAdES, level B-T). Give `addSignature()` a `timestamp` function that carries the request to the authority of your choice (RFC 3161): the library never goes online itself, and the request holds nothing of the document. The answer is checked before it goes in the file.

`verifySignatures()` and `pdfbastion verify` report the `timestamp` of a signature, and whether it leads to an authority you trust.

A new error code, `TIMESTAMP_FAILED`, says that the function failed or that its answer is not a timestamp of this signature.
