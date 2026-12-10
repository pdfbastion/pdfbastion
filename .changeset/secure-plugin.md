---
'@pdfbastion/secure': minor
---

Add `securePlugin`, which implements `protect` (AES-256 or AES-128, user and owner passwords,
permissions), `unlock` (known password only, on the engine that holds the document) and
`sanitize` (metadata, JavaScript, embedded files, hidden layers with their content, form actions,
thumbnails, private data, and links on request).
