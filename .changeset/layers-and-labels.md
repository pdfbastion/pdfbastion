---
'@pdfbastion/core': patch
---

Layers and page labels follow their pages:

- `merge` and `split` keep the layers of the pages they copy. Before, the content of a layer hidden
  by default became visible in the parts of a split and in the files merged in.
- `merge`, `split`, `extract`, `removePages`, `reorder`, `duplicate` and `insertBlank` keep the page
  labels (i, ii, 1, 2…) on the right pages. Before, they stayed at their old position or were lost.
