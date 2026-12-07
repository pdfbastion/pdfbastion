---
'@pdfbastion/core': minor
---

Add the content operations `addText`, `addImage`, `addShape`, `watermark`, `pageNumbers` and
`headerFooter`. Coordinates are points from the top-left corner of the displayed page (crop box
and rotation applied). Text uses the 14 standard fonts, or a TrueType/OpenType font file embedded
as a subset through `@cantoo/fontkit` (new dependency, MIT, loaded only when a font file is
used); a character the font cannot write fails with `INVALID_ARGUMENT`, naming it. Each drawing
goes into its own content stream, over or (`behind: true`) under the existing content. Also adds
the `@pdfbastion/core/internal` and `@pdfbastion/core/internal/pdf-lib` entries, reserved for the
official plugins.
