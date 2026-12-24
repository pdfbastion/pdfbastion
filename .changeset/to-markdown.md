---
'@pdfbastion/core': minor
'@pdfbastion/cli': minor
'pdfbastion': minor
---

`toMarkdown()` gives the text of a PDF with its structure: titles, paragraphs, lists, tables, links, bold and italic. It follows the tags of the document when it has some, and works the structure out from the layout otherwise. Page numbers are left out, repeated headers are written once, and what goes on to the next page is put back together.

On the command line: `pdfbastion text report.pdf --markdown -o report.md`.
