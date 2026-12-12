---
'pdfbastion': patch
'@pdfbastion/core': patch
---

`toText({ withPositions: true })` gives one run per line for text drawn vertically or upside down
(such as page numbers on rotated pages), instead of about one run per character. Commas, quotes and
other small characters no longer split a line either. The boxes of `search`, `findPersonalData` and
matched redactions follow: one per line.
