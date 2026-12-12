---
'@pdfbastion/core': minor
'@pdfbastion/secure': minor
'@pdfbastion/cli': minor
---

Add `doc.layers()`, which lists the layers of a document with their groups and whether they show, and
`setLayers({ show, hide })`, which chooses the ones shown when the file is opened and in `toImages()`.
Hidden content stays in the file: `sanitize()` removes it. `pdfbastion info` lists the layers.

`sanitize()` now also removes the layers that hide themselves on screen through an automatic state.
