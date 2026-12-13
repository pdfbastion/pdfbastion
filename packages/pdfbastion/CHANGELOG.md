# pdfbastion

## 0.4.0

### Patch Changes

- Updated dependencies [04b2f8c]
  - @pdfbastion/core@0.4.0
  - @pdfbastion/annotate@0.4.0
  - @pdfbastion/compare@0.4.0
  - @pdfbastion/forms@0.4.0
  - @pdfbastion/optimize@0.4.0
  - @pdfbastion/secure@0.4.0

## 0.3.1

### Patch Changes

- Updated dependencies [0ad0feb]
  - @pdfbastion/core@0.3.1
  - @pdfbastion/secure@0.3.1
  - @pdfbastion/annotate@0.3.1
  - @pdfbastion/compare@0.3.1
  - @pdfbastion/forms@0.3.1
  - @pdfbastion/optimize@0.3.1

## 0.3.0

### Patch Changes

- Updated dependencies [f0c8db4]
- Updated dependencies [1b23d73]
- Updated dependencies [658fca0]
- Updated dependencies [161c6a9]
  - @pdfbastion/core@0.3.0
  - @pdfbastion/secure@0.3.0
  - @pdfbastion/annotate@0.3.0
  - @pdfbastion/compare@0.3.0
  - @pdfbastion/forms@0.3.0
  - @pdfbastion/optimize@0.3.0

## 0.2.2

### Patch Changes

- Updated dependencies [ba055c3]
- Updated dependencies [ba055c3]
  - @pdfbastion/core@0.2.2
  - @pdfbastion/secure@0.2.2
  - @pdfbastion/annotate@0.2.2
  - @pdfbastion/compare@0.2.2
  - @pdfbastion/forms@0.2.2
  - @pdfbastion/optimize@0.2.2

## 0.2.1

### Patch Changes

- Updated dependencies [20e8318]
  - @pdfbastion/core@0.2.1
  - @pdfbastion/annotate@0.2.1
  - @pdfbastion/compare@0.2.1
  - @pdfbastion/forms@0.2.1
  - @pdfbastion/optimize@0.2.1
  - @pdfbastion/secure@0.2.1

## 0.2.0

### Minor Changes

- d01bb5d: Add `bates`: consecutive, zero-padded identifiers (`ACME-000001`) on every page or on selected
  pages, with `prefix`, `suffix`, `start`, `digits` and the style and position options of
  `pageNumbers`. A `BATES_DIGITS_EXCEEDED` warning tells when numbers outgrow `digits`.
- bda0720: Add `compare(before, after)` in the new package `@pdfbastion/compare`, included in `pdfbastion`: for
  each page, the areas that look different with a picture of the changes, and the words added or
  removed. Added and removed pages are found from their text. New command
  `pdfbastion compare <before> <after> [-o <dir>]`.
- a659cb9: Add `addFormField`: create text fields, checkboxes, radio groups, dropdowns, list boxes and empty
  signature fields, upright on rotated pages. A name already in the form fails with the new
  `FIELD_EXISTS` error code.
  
  `fillForm` now keeps the automatic font size of a field: filling it again with a longer text, here
  or in a PDF reader, fits the new text.
- e8d947c: Add `nUp` (2, 4, 6, 9 or 16 pages on each sheet) and `booklet` (pages ordered for folding, with
  blank pages up to a multiple of 4). Pages stay vector and text stays text; bookmarks follow their
  page. Links, annotations and form fields are not kept (`ANNOTATIONS_NOT_KEPT` warning).
- 94f45da: Add `verifySignatures(file, { trusted })`: for each digital signature, whether the signed content
  was changed, whether something was added after signing, and whether the signer's certificate leads
  to one you trust. RSA (PKCS#1 v1.5, PSS) and ECDSA, SHA-256 to SHA-512, offline: revoked
  certificates are not detected. New command `pdfbastion verify <file> [--trust <cert>]`.

### Patch Changes

- d9021b7: The npm page of each package links to the documentation, docs.pdfbastion.com.
- 7c4cc36: `toText({ withPositions: true })` gives one run per line for text drawn vertically or upside down
  (such as page numbers on rotated pages), instead of about one run per character. Commas, quotes and
  other small characters no longer split a line either. The boxes of `search`, `findPersonalData` and
  matched redactions follow: one per line.
- a103b5d: `fontSize` in `toText({ withPositions: true })` is now the size as displayed, in points. It was the
  raw size in the PDF's font operator, which ignores the scale of the text: a size of 1 scaled 12
  times gave 1 and now gives 12, a flipped size of -12 gave -12 and now gives 12, and a size of 24
  scaled by half gave 24 and now gives 12. Text without such a scale keeps the same value. Lines of
  text drawn with a size of 1 or a negative size are no longer split into several runs.
- Updated dependencies [d01bb5d]
- Updated dependencies [bda0720]
- Updated dependencies [d9021b7]
- Updated dependencies [a659cb9]
- Updated dependencies [e8d947c]
- Updated dependencies [7c4cc36]
- Updated dependencies [a103b5d]
- Updated dependencies [94f45da]
  - @pdfbastion/core@0.2.0
  - @pdfbastion/compare@0.2.0
  - @pdfbastion/forms@0.2.0
  - @pdfbastion/annotate@0.2.0
  - @pdfbastion/secure@0.2.0
  - @pdfbastion/optimize@0.2.0

## 0.1.0

### Minor Changes

- 9e82254: Register the annotate plugin on import: `addAnnotation`, `removeAnnotations` and
  `flattenAnnotations` work without `use()`.
- 292c1de: Register the forms plugin on import: `fillForm`, `flattenForm` and `signVisual` work without
  `use()`.
- d86ea30: Register `optimizePlugin`: `compress()` works without `use()`.
- 2448cdd: Register `securePlugin`: `protect()`, `unlock()` and `sanitize()` work without `use()`.
- 8ffd89b: Ship a worker script with the official plugins: forms, annotate, secure and optimize operations
  now run in workers, mixed with core operations, instead of on the calling thread.
- 1d35f02: Create the package structure: ESM + CJS builds with bundled type declarations, Node 20+ and evergreen browsers.

### Patch Changes

- 2c0a043: Next.js (Turbopack) builds no longer fail with "Can't resolve <dynamic>" when the packages are
  linked from a workspace rather than installed under `node_modules`: the Node worker URL is kept
  out of bundlers' static analysis.
- Updated dependencies [5068ee6]
- Updated dependencies [9978bd6]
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
- Updated dependencies [8b4de98]
- Updated dependencies [2c0a043]
- Updated dependencies [2b314a9]
- Updated dependencies [3f9b5d5]
- Updated dependencies [3d4524b]
- Updated dependencies [1d35f02]
- Updated dependencies [9579a34]
- Updated dependencies [2578d0b]
- Updated dependencies [03d34f0]
  - @pdfbastion/annotate@0.1.0
  - @pdfbastion/core@0.1.0
  - @pdfbastion/forms@0.1.0
  - @pdfbastion/optimize@0.1.0
  - @pdfbastion/secure@0.1.0
