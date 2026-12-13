# @pdfbastion/cli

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

- bda0720: Add `compare(before, after)` in the new package `@pdfbastion/compare`, included in `pdfbastion`: for
  each page, the areas that look different with a picture of the changes, and the words added or
  removed. Added and removed pages are found from their text. New command
  `pdfbastion compare <before> <after> [-o <dir>]`.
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
  - @pdfbastion/compare@0.2.0
  - @pdfbastion/forms@0.2.0
  - @pdfbastion/annotate@0.2.0
  - @pdfbastion/secure@0.2.0
  - @pdfbastion/optimize@0.2.0

## 0.1.0

### Minor Changes

- 9e82254: `pdfbastion run` runs recipes that use the annotation operations.
- a45a62f: Add the `pdfbastion` command with `merge`, `split`, `rotate`, `info` and `run` (recipes), stdin and
  stdout through `-`, outputs that are never overwritten without `--force`, and exit codes 0 (success),
  1 (failure, with the library's error code) and 2 (invalid command line). `main(argv)` runs it from
  code.
- 292c1de: `pdfbastion run` runs recipes that use the forms operations (`fillForm`, `flattenForm`,
  `signVisual`) and the content operations.
- d86ea30: Recipes run by `pdfbastion run` can use `compress`, `repair` and the `text` output.
- ab2e773: Add `pdfbastion redact` with `--detect`, `--text`, `--pattern`, `--area`, `--fill` and
  `--overlay`.
- 2448cdd: Recipes run by `pdfbastion run` can use `protect`, `unlock` and `sanitize`, and the `imageFiles`
  output, which writes the extracted images to the output directory.
- 1d35f02: Create the package structure: ESM + CJS builds with bundled type declarations, Node 20+ and evergreen browsers.

### Patch Changes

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
