# @pdfbastion/annotate

## 0.4.0

### Patch Changes

- Updated dependencies [04b2f8c]
  - @pdfbastion/core@0.4.0

## 0.3.1

### Patch Changes

- Updated dependencies [0ad0feb]
  - @pdfbastion/core@0.3.1

## 0.3.0

### Minor Changes

- 161c6a9: Exchange annotations with other PDF applications through XFDF files: `exportXfdf(file)` writes them,
  `importXfdf({ xfdf })` adds them to a document and draws each one. Authors, dates and answers are
  kept, and an annotation imported again replaces the one of the same name. On the command line:
  `pdfbastion xfdf export` and `pdfbastion xfdf import`.

### Patch Changes

- Updated dependencies [f0c8db4]
- Updated dependencies [1b23d73]
- Updated dependencies [658fca0]
- Updated dependencies [161c6a9]
  - @pdfbastion/core@0.3.0

## 0.2.2

### Patch Changes

- Updated dependencies [ba055c3]
- Updated dependencies [ba055c3]
  - @pdfbastion/core@0.2.2

## 0.2.1

### Patch Changes

- Updated dependencies [20e8318]
  - @pdfbastion/core@0.2.1

## 0.2.0

### Patch Changes

- d9021b7: The npm page of each package links to the documentation, docs.pdfbastion.com.
- Updated dependencies [d01bb5d]
- Updated dependencies [bda0720]
- Updated dependencies [d9021b7]
- Updated dependencies [a659cb9]
- Updated dependencies [e8d947c]
- Updated dependencies [7c4cc36]
- Updated dependencies [a103b5d]
- Updated dependencies [94f45da]
  - @pdfbastion/core@0.2.0

## 0.1.0

### Minor Changes

- 9978bd6: Add `annotatePlugin`, which implements `addAnnotation` (highlight, underline, strikeout, note,
  freeText, ink and stamp, with appearances drawn by the library), `removeAnnotations` (by page,
  type or id; form fields kept, popups removed with their annotation) and `flattenAnnotations`
  (appearances drawn into the pages; form fields and links kept).
- 1d35f02: Create the package structure: ESM + CJS builds with bundled type declarations, Node 20+ and evergreen browsers.

### Patch Changes

- 5068ee6: List annotations with the helpers now shared with `openDocument()` in `@pdfbastion/core`: same
  type names and ids.
- Updated dependencies [2790143]
- Updated dependencies [79f9ab1]
- Updated dependencies [1f5954f]
- Updated dependencies [9adb91e]
- Updated dependencies [9009548]
- Updated dependencies [c9ff5ce]
- Updated dependencies [866fbe6]
- Updated dependencies [3f9b5d5]
- Updated dependencies [62456c8]
- Updated dependencies [91875bd]
- Updated dependencies [a51c8da]
- Updated dependencies [2c0a043]
- Updated dependencies [3d4524b]
- Updated dependencies [1d35f02]
  - @pdfbastion/core@0.1.0
