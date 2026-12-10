---
'@pdfbastion/core': minor
---

Add `setBookmarks`, `addAttachment` and `removeAttachments`, and `extractImages()` with PDFium:
gray and RGB JPEGs returned as they are, other images decoded to PNG, each image once. Recipes
gain the `imageFiles` output kind. An encrypted input that opens without a password now needs its
owner password to be unlocked or protected again; `protect()` must be the last step on its
engine, reach a saved PDF and not be saved incrementally, and `sanitize()` cannot be saved
incrementally either.
