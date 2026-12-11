# @pdfbastion/secure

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
