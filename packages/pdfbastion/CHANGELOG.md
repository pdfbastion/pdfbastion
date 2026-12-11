# pdfbastion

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
