---
'@pdfbastion/core': minor
'pdfbastion': minor
---

`crop()`, `resize()` and `addLink()` now work: cut the margins of pages or keep an area, change the paper size with everything placed on it, and add links to web addresses or pages. `crop()` takes `{ area }` or `{ margins }`.

Removed: `grayscale()`, which always failed.
