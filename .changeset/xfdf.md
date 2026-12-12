---
'@pdfbastion/core': minor
'@pdfbastion/annotate': minor
'@pdfbastion/cli': minor
---

Exchange annotations with other PDF applications through XFDF files: `exportXfdf(file)` writes them,
`importXfdf({ xfdf })` adds them to a document and draws each one. Authors, dates and answers are
kept, and an annotation imported again replaces the one of the same name. On the command line:
`pdfbastion xfdf export` and `pdfbastion xfdf import`.
