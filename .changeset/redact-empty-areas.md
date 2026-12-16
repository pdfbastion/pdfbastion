---
'@pdfbastion/core': patch
'@pdfbastion/secure': patch
'@pdfbastion/cli': patch
'pdfbastion': patch
---

Fix two defects of `redact({ areas })`:

- **Text left under an area on a scan read by OCR.** When an area covered a word of the picture but stopped above the bottom of its line, the picture was painted but the hidden text could stay in the file, where it could still be searched and copied. The text under an area is now always removed, and checked: `redact()` fails rather than save a file where some is left. If you redacted scans by area with an earlier version, redact the original files again.
- An area with no text under it (an empty part of a page, a picture, a blank page) no longer fails with `INTERNAL`: the box is drawn.
