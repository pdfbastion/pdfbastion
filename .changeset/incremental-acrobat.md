---
'pdfbastion': patch
'@pdfbastion/core': patch
'@pdfbastion/secure': patch
'@pdfbastion/cli': patch
---

Files saved with `save({ incremental: true })` keep their digital signatures valid in Adobe Acrobat. When the file listed its objects in a stream, as most files do today, the changes were added with a table instead: Acrobat then called the signatures invalid, although nothing signed had changed.

The docs now say which changes Acrobat accepts after signing: filled fields, comments and more signatures, but not text or drawings on a page.
