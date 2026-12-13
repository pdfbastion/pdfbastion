# @pdfbastion/secure

## 0.4.0

### Patch Changes

- Updated dependencies [04b2f8c]
  - @pdfbastion/core@0.4.0

## 0.3.1

### Patch Changes

- 0ad0feb: Security: `redact({ text })` and `redact({ detect })` cover the words of scans read by OCR. Software
  such as Tesseract puts invisible text over the picture of a page, in a font without shapes: the
  text was removed, but only a thin line was drawn over the picture, where the words could still be
  read. Redact again, from the original, the scans redacted by text with an earlier version. The boxes
  of `search()`, `findPersonalData()` and `toText({ withPositions: true })` are now as high as the
  line for such text.
- Updated dependencies [0ad0feb]
  - @pdfbastion/core@0.3.1

## 0.3.0

### Minor Changes

- f0c8db4: Add `doc.layers()`, which lists the layers of a document with their groups and whether they show, and
  `setLayers({ show, hide })`, which chooses the ones shown when the file is opened and in `toImages()`.
  Hidden content stays in the file: `sanitize()` removes it. `pdfbastion info` lists the layers.
  
  `sanitize()` now also removes the layers that hide themselves on screen through an automatic state.

### Patch Changes

- Updated dependencies [f0c8db4]
- Updated dependencies [1b23d73]
- Updated dependencies [658fca0]
- Updated dependencies [161c6a9]
  - @pdfbastion/core@0.3.0

## 0.2.2

### Patch Changes

- ba055c3: Security: `protect()` left some texts readable in the file: those written in the pages and the
  catalog themselves (such as annotations stored in a page, or the language), in attachment details
  (dates), in signature details, and in objects changed by an earlier incremental save. Page contents,
  attachments, metadata and most annotations were encrypted. Protect again, from the original, the
  files that hold sensitive texts.
- Updated dependencies [ba055c3]
- Updated dependencies [ba055c3]
  - @pdfbastion/core@0.2.2

## 0.2.1

### Patch Changes

- Updated dependencies [20e8318]
  - @pdfbastion/core@0.2.1

## 0.2.0

### Minor Changes

- 94f45da: Add `verifySignatures(file, { trusted })`: for each digital signature, whether the signed content
  was changed, whether something was added after signing, and whether the signer's certificate leads
  to one you trust. RSA (PKCS#1 v1.5, PSS) and ECDSA, SHA-256 to SHA-512, offline: revoked
  certificates are not detected. New command `pdfbastion verify <file> [--trust <cert>]`.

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

- 1d35f02: Create the package structure: ESM + CJS builds with bundled type declarations, Node 20+ and evergreen browsers.
- 9579a34: `redact({ detect })` finds personal data with checksums and removes it from the pages, form
  fields, annotations, metadata, XMP and bookmarks.
- 2578d0b: Add `securePlugin`, which implements `protect` (AES-256 or AES-128, user and owner passwords,
  permissions), `unlock` (known password only, on the engine that holds the document) and
  `sanitize` (metadata, JavaScript, embedded files, hidden layers with their content, form actions,
  thumbnails, private data, and links on request).
- 03d34f0: Add `redact`: true redaction by area, text and regular expression. Text, image pixels and paths
  are removed from the pages; matching annotations and form fields are removed; matches are cut
  from metadata, XMP, bookmarks and other strings of the file. `detect` is not available yet.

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
