# @pdfbastion/core

## 0.1.0

### Minor Changes

- 2790143: Document the annotation types (`AnnotationInput`, `AnnotationFilter` and the annotation id
  format) and extend the internal drawing kit for annotation appearances.
- 79f9ab1: Add the content operations `addText`, `addImage`, `addShape`, `watermark`, `pageNumbers` and
  `headerFooter`. Coordinates are points from the top-left corner of the displayed page (crop box
  and rotation applied). Text uses the 14 standard fonts, or a TrueType/OpenType font file embedded
  as a subset through `@cantoo/fontkit` (new dependency, MIT, loaded only when a font file is
  used); a character the font cannot write fails with `INVALID_ARGUMENT`, naming it. Each drawing
  goes into its own content stream, over or (`behind: true`) under the existing content. Also adds
  the `@pdfbastion/core/internal` and `@pdfbastion/core/internal/pdf-lib` entries, reserved for the
  official plugins.
- 9adb91e: Add personal-data detectors (email, phone, IBAN, card, NIR, SIRET, SIREN, date of birth after a
  label) for `redact({ detect })`, and `PdfDocument.findPersonalData(detectors)` to list them with
  their boxes before redacting.
- 9009548: Add the runtime: `pdf()` pipelines with `save`, `saveAll` and `info`, `runRecipe`, `configure`
  and `use`. Page operations run on pdf-lib, loaded on first use: `merge` (with form fields and
  bookmarks), `split` (ranges, every N pages, maximum size, bookmarks), `extract`, `removePages`,
  `reorder`, `rotate`, `duplicate`, `insertBlank` and `setMetadata`. `RecipeInput` gains an
  optional `password`, and the plugin authoring types (`@beta`) now describe engines and
  operation implementations.
- c9ff5ce: Plugin operations can run in two phases on two engines (`finish: { engine, load }` on
  `OperationDefinition`). Add the `redact` argument schema and the PDFium redaction engine used by
  `@pdfbastion/secure`: text removed from content streams and form XObjects, image pixels
  painted, overlapping paths removed, boxes drawn. `redact()` cannot be saved incrementally.
- 866fbe6: Render pages to PNG, JPEG or WebP with `toImages({ pages, format, dpi, quality, background })`,
  on the PDFium engine loaded lazily from WASM, and create PDFs from JPEG, PNG and WebP images with
  `fromImages(images, { pageSize, orientation, margin, fit })` (JPEG EXIF orientation applied, JPEG
  bytes embedded as they are). The WASM files ship in `dist/wasm/` and can be self-hosted with
  `configure({ wasm: { baseUrl } })` or located with `wasm.resolve`, also from workers. Adds
  `fromImages` to `OperationArgs`, and `EngineAdapter.create()` and `OperationContext.readInput()`
  to the beta plugin API.
- 3f9b5d5: Add `setBookmarks`, `addAttachment` and `removeAttachments`, and `extractImages()` with PDFium:
  gray and RGB JPEGs returned as they are, other images decoded to PNG, each image once. Recipes
  gain the `imageFiles` output kind. An encrypted input that opens without a password now needs its
  owner password to be unlocked or protected again; `protect()` must be the last step on its
  engine, reach a saved PDF and not be saved incrementally, and `sanitize()` cannot be saved
  incrementally either.
- 62456c8: Add `toText()` (plain text, or runs with boxes in displayed-page coordinates) and `repair()`, both
  on PDFium, and `openDocument()`: pages with `render()` and `text()`, `search()`, form fields and
  values, annotations, attachments, bookmarks and info, in a worker of its own until `close()`. The
  JPEG decoder (`mozjpeg_dec.wasm`) is now shipped in `dist/wasm/`.
- 91875bd: The pool can run another worker script that registers plugins (internal hook used by
  `pdfbastion`); runs whose steps all come from core or those plugins go to workers.
- a51c8da: Run pipelines and recipes in a worker pool (Web Workers in browsers, `worker_threads` in Node),
  configured with `configure({ workers })`. Input and result bytes are transferred, progress and
  warnings are forwarded, and aborting or a timeout terminates the worker running the job. Runs fall
  back to the calling thread when workers are disabled or unavailable.
- 3d4524b: Define the public API types (pipeline, terminal methods, document API, recipes, configuration, plugins) and add `PdfBastionError`, `isPdfBastionError` and `ERROR_CODES`.
- 1d35f02: Create the package structure: ESM + CJS builds with bundled type declarations, Node 20+ and evergreen browsers.

### Patch Changes

- 1f5954f: Output bytes are typed `Uint8Array<ArrayBuffer>` (`save()`, `saveAll()` files, `toImages()` pages,
  `runRecipe` PDF results), so they can be passed to `new Blob()`, `Response` or `crypto.subtle`
  without a cast under TypeScript 5.7 and later. Inputs still accept any `Uint8Array`.
  
  Vite no longer warns about `new URL("../worker.ts", import.meta.url)` when bundling the package:
  the worker path used by Node `worker_threads` is no longer a literal that bundlers try to resolve.
  The README documents the Vite settings the dev server needs and notes that Next.js needs none.
- 2c0a043: Next.js (Turbopack) builds no longer fail with "Can't resolve <dynamic>" when the packages are
  linked from a workspace rather than installed under `node_modules`: the Node worker URL is kept
  out of bundlers' static analysis.
