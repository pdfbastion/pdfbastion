# @pdfbastion/forms

## 0.4.0

### Patch Changes

- Updated dependencies [04b2f8c]
  - @pdfbastion/core@0.4.0

## 0.3.1

### Patch Changes

- Updated dependencies [0ad0feb]
  - @pdfbastion/core@0.3.1

## 0.3.0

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

### Minor Changes

- a659cb9: Add `addFormField`: create text fields, checkboxes, radio groups, dropdowns, list boxes and empty
  signature fields, upright on rotated pages. A name already in the form fails with the new
  `FIELD_EXISTS` error code.
  
  `fillForm` now keeps the automatic font size of a field: filling it again with a longer text, here
  or in a PDF reader, fits the new text.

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

- 8b4de98: Add `formsPlugin`, which implements `fillForm` (text, checkbox, radio, dropdown and list fields,
  values checked against the field, appearances redrawn, XFA data removed with a warning),
  `flattenForm` and `signVisual` (image or typed signature in an area, optional date under it and
  initials on the other pages).
- 1d35f02: Create the package structure: ESM + CJS builds with bundled type declarations, Node 20+ and evergreen browsers.

### Patch Changes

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
