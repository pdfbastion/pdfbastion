---
'@pdfbastion/core': patch
'pdfbastion': patch
---

The error for HEIC and AVIF images no longer asks for a plugin that does not exist: it says to convert the image to JPEG, PNG or WebP. The documentation now has a page to move from 0.4 to 0.5, and says that `sanitize()` keeps links unless `links: true`.
