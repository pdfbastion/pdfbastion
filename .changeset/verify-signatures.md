---
'pdfbastion': minor
'@pdfbastion/core': minor
'@pdfbastion/secure': minor
'@pdfbastion/cli': minor
---

Add `verifySignatures(file, { trusted })`: for each digital signature, whether the signed content
was changed, whether something was added after signing, and whether the signer's certificate leads
to one you trust. RSA (PKCS#1 v1.5, PSS) and ECDSA, SHA-256 to SHA-512, offline: revoked
certificates are not detected. New command `pdfbastion verify <file> [--trust <cert>]`.
