---
'pdfbastion': minor
'@pdfbastion/core': minor
'@pdfbastion/cli': minor
---

`fromMarkdown()` and `fromText()` make a PDF from a text. Markdown keeps its headings, as bookmarks too, its emphasis, links, lists, quotes, code and tables, and the images you give. Nothing is downloaded. The source is a file, or the text itself as `{ text }`, and any step can follow.

On the command line: `pdfbastion create notes.md -o notes.pdf`.

New warnings: `CHARACTERS_REPLACED`, `HTML_IGNORED` and `IMAGE_NOT_INCLUDED`.
