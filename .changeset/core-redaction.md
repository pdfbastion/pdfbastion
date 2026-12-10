---
'@pdfbastion/core': minor
---

Plugin operations can run in two phases on two engines (`finish: { engine, load }` on
`OperationDefinition`). Add the `redact` argument schema and the PDFium redaction engine used by
`@pdfbastion/secure`: text removed from content streams and form XObjects, image pixels
painted, overlapping paths removed, boxes drawn. `redact()` cannot be saved incrementally.
