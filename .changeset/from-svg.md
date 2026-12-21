---
'@pdfbastion/core': minor
'@pdfbastion/cli': minor
'pdfbastion': minor
---

`fromSVG()` makes a PDF from an SVG drawing: shapes, gradients, patterns, clips, masks and texts stay what they are, sharp at any size. Nothing is downloaded, and what a PDF cannot hold (filters, HTML) is left out with the new `SVG_PARTS_IGNORED` warning.

On the command line: `pdfbastion create plan.svg -o plan.pdf`.
