# @pdfbastion/core

Core of PDF Bastion: the pipeline, recipes, plugin registry, errors, the page operations, text,
images and shapes on pages, page rendering, text extraction, repair, PDF creation from images,
and `openDocument` to read a PDF without a pipeline.
Everything runs locally: the library never makes a network request.

Part of [PDF Bastion](https://github.com/pdfbastion/pdfbastion). The API is stable:
[what a new version may change](https://docs.pdfbastion.com/docs/concepts/versions).

## Install

```bash
npm install @pdfbastion/core
```

## Pipeline

A pipeline is immutable and lazy. Each operation returns a new pipeline; nothing is read until a
terminal method (`save`, `saveAll`, `toImages`, `toText`, `info`) runs.

```ts
import { pdf } from '@pdfbastion/core';

const bytes = await pdf(file) // Uint8Array, ArrayBuffer, Blob/File, ReadableStream or (Node) a path
  .merge([annex, { input: appendix, password: 'secret' }], { at: 'end' })
  .removePages('2, 8-last')
  .rotate({ pages: 'odd', degrees: 90 })
  .setMetadata({ title: 'Contract', author: null }) // null removes a field
  .save();

const parts = await pdf(file).split({ every: 10, fileName: '{name}-part-{index}' }).saveAll();
const info = await pdf(file).info();
```

Pages are 1-based; negative numbers count from the end. A page number always refers to the
document as it is at that step.

Operations available in this package: `merge` (form fields and bookmarks included), `split`
(`ranges`, `every`, `maxBytes`, `byBookmarks`), `extractPages`, `removePages`, `removeBlankPages`, `reorder`, `rotate`,
`crop`, `resize`, `duplicate`, `insertBlank`, `nUp`, `booklet`, `setMetadata`, `repair`, `setBookmarks`, `setLayers`,
`setPageLabels`, `addAttachment`, `removeAttachments`, and the content operations below (`addText`, `addImage`, `addShape`, `addLink`,
`watermark`, `pageNumbers`, `bates`, `headerFooter`). Other operations are declared and typed here and
provided by plugins (`@pdfbastion/forms`, `annotate`, `secure`, `optimize`); without the plugin
they fail with `UNSUPPORTED_OPERATION`, naming the package to install.

### Saving

- JavaScript is removed, with a `JAVASCRIPT_REMOVED` warning, unless `save({ keepJavaScript: true })`.
- `save({ deterministic: true })` gives byte-identical output for identical input and steps.
- `save({ linearize: true })` orders the file so that a reader can show the first page before the
  rest is downloaded ("fast web view"). Not possible with `incremental`.
- `save({ incremental: true })` appends the changes to the original bytes, which keeps what was
  signed intact. Adobe Acrobat still calls a signature invalid when the content of the pages changes after
  it; filled fields, comments and more signatures are fine. `protect()` and `sanitize()` cannot be saved this way: encryption
  covers every object, and removed data would stay in the original bytes.
- An encrypted input is never saved without its encryption by accident: the pipeline needs
  `unlock()` or `protect()` (from `@pdfbastion/secure`). Reading its text, images or info needs
  neither, also after other steps.
- `split(…).saveAll()` takes the same options, except `incremental`.

### Progress, warnings, abort

```ts
await pdf(file)
  .extractPages('1-3')
  .save({
    signal: controller.signal,
    onProgress: ({ percent, stage }) => {},
    onWarning: ({ code, message }) => {},
  });
```

### Rendering pages

`toImages()` renders pages with PDFium, loaded on first use, after the pipeline's steps.

```ts
const pages = await pdf(file).toImages({
  pages: '1-3', // default: all
  format: 'jpeg', // 'png' (default), 'jpeg' or 'webp'
  dpi: 150, // default 144
  quality: 80, // JPEG and WebP, 1–100, default 85
  background: '#ffffff', // default; 'transparent' for PNG and WebP
});
// [{ page: 1, bytes: Uint8Array, mimeType: 'image/jpeg', width: 1275, height: 1650 }, …]
```

Pages render as displayed (crop box and rotation applied), with annotations and form fields. An
encrypted file renders with its password, without `unlock()`. A page above 50 million pixels fails
with `LIMIT_EXCEEDED`: lower the dpi. The same WASM builds run in every browser and in Node, so a
page gives the same pixels everywhere.

### Text

`toText()` reads the text of the pages with PDFium, after the pipeline's steps.

```ts
const text = await pdf(file).toText({ pages: '1-3' }); // pages separated by a form feed (\f)
const runs = await pdf(file).toText({ withPositions: true });
const markdown = await pdf(file).toMarkdown(); // titles, lists, tables, links, bold and italic
const [table] = await pdf(file).toTables(); // { page: 1, rows: [['Item', 'Price'], …] }
const csv = table && tableToCSV(table); // formulas are neutralized
// [{ page: 1, text: 'Invoice 2026-12', area: { x: 72, y: 61.6, width: 115, height: 13.4 }, fontSize: 14 }, …]
```

- Lines end with `\n`; trailing spaces are removed.
- A run is text on one line, in one font size, without a wide gap.
- Boxes are in points from the top-left corner of the page as displayed (rotation applied), the
  frame every other option uses.
- Text drawn as images (scans) is not text: read it first with [`@pdfbastion/ocr`](../ocr).

### Images in the pages

`extractImages()` returns the images drawn on the pages, after the pipeline's steps, read with
PDFium.

```ts
const files = await pdf(file).extractImages({ pages: '1-3', minSize: 32 });
// [{ name: 'page-1-image-1.jpg', bytes, mimeType: 'image/jpeg' }, …]
```

- A gray or RGB JPEG is returned byte for byte (`.jpg`), with no quality loss.
- Every other image (CMYK, JPEG 2000, JBIG2, indexed…) is decoded by PDFium at its own resolution
  and encoded as PNG. Masks and transparency are not applied.
- An image drawn several times is returned once, named after the first page it appears on.
- `minSize` skips images smaller than that many pixels on either side (icons, bullets).

### Bookmarks and attachments

```ts
const out = await pdf(file)
  .setBookmarks([
    { title: 'Summary', page: 1 },
    { title: 'Annexes', page: 4, children: [{ title: 'Annex A', page: 5 }] },
  ])
  .addAttachment({ file: csv, name: 'data.csv', mimeType: 'text/csv' })
  .removeAttachments(['old.xlsx']) // or removeAttachments() for all
  .save();
```

`setBookmarks` replaces the outline (an empty list removes it). `addAttachment` replaces an
attachment of the same name; `removeAttachments` fails on an unknown name, so a typo never leaves
a file in the document.

### Layers

```ts
await using doc = await openDocument(file);
await doc.layers(); // [{ id, name, visible, path }]

const out = await pdf(file)
  .setLayers({ show: ['English'], hide: ['Draft'] })
  .save();
```

`setLayers` chooses the layers shown when the file is opened, and in `toImages()`. A name shared by
several layers changes them all; use an `id` for one of them. An unknown layer gives a
`LAYER_NOT_FOUND` warning. **Hidden is not removed**: the content stays in the file and any reader
can show it. `sanitize()` (from `@pdfbastion/secure`) removes hidden layers.

### Page labels

```ts
const out = await pdf(file)
  .setPageLabels([
    { from: 1, style: 'lowerRoman' }, // i, ii, iii, iv
    { from: 5 }, // 1, 2, 3…
    { from: -2, style: 'upperLetters', prefix: 'Annex ' }, // Annex A, Annex B
  ])
  .save();
```

Page labels are the numbers a reader shows next to the pages; `setPageLabels` draws nothing
(`pageNumbers` does). Each range runs to the next one, and an empty list removes the labels. They
follow their page when pages are moved, removed or copied. `doc.pageLabels()` reads them.

### Repair

`repair()` rewrites a damaged file: PDFium rebuilds a broken cross-reference table when it opens
the file, and saving writes a clean one. Of a file cut before its end, it keeps the pages that can
still be read, with a `REPAIR_INCOMPLETE` warning. When the list of the pages is lost too, the
warning says to check their order. Other steps can follow it. A file with no page
left, or encrypted and cut, fails with `CORRUPT_FILE`.

```ts
const fixed = await pdf(damaged).repair().save();
```

### Creating a PDF from images

```ts
import { fromImages } from '@pdfbastion/core';

const bytes = await fromImages([photo1, photo2, scan], {
  pageSize: 'A4', // default 'image': each page is the image size, at 96 dpi
  orientation: 'auto', // 'auto' (default) turns each page to its image, or 'portrait' / 'landscape'
  margin: 36, // points, or { top, right, bottom, left }
  fit: 'contain', // 'contain' (default), 'cover' (cropped to the page) or 'stretch'
}).save();
```

JPEG, PNG and WebP are accepted, detected from their content. JPEG files are embedded as they are
(no re-encoding) and their EXIF orientation is applied; WebP is converted to lossless PNG.
HEIC photos need the package [`@pdfbastion/heic`](../heic), and TIFF files
[`@pdfbastion/tiff`](../tiff), which gives a page for each of theirs. AVIF is not supported: convert it
first. `fromImages()` starts a pipeline like `pdf()`, so other operations
can follow.

### Accessibility

`checkAccessibility(file)` finds what makes a document hard to read with a screen reader, as far as a
program can tell. It is not a certificate.

```ts
import { checkAccessibility } from '@pdfbastion/core';

const { issues, checked } = await checkAccessibility(file);
// [{ rule: 'language', message: 'The document does not say its language.' }, { rule: 'image-alt', page: 3, … }]
```

`setMetadata({ title, language })` corrects the two most common issues.

### Creating a PDF from text or Markdown

```ts
import { fromMarkdown, fromText } from '@pdfbastion/core';

const report = await fromMarkdown(file, {
  pageSize: 'A4', // default
  margin: 56, // points, default
  fontSize: 11, // default
  images: { 'logo.png': logo }, // by the address the text gives them
}).save();

const letter = await fromText({ text: 'Dear Ann,' }, { font: 'Courier' }).save();
```

The source is a file (in Node.js, a string is a path), or the text itself as `{ text }`. Markdown is
CommonMark, with tables, strikethrough and task lists. HTML is left out (`HTML_IGNORED` warning), and
images are never downloaded (`IMAGE_NOT_INCLUDED`). Headings become bookmarks, unless
`bookmarks: false`. `fromText()` keeps the lines, and starts a page at a form feed.

A character that the font lacks fails with `INVALID_ARGUMENT`; `missingCharacters: 'replace'` writes `?`
instead. For other scripts than Latin ones, give font files: `fonts: { regular, bold, italic, code }`,
or `font: { file }` for `fromText()`. Arabic, Hebrew and the scripts of India cannot be written yet.

### Creating a PDF from an SVG drawing

```ts
import { fromSVG } from '@pdfbastion/core';

const plan = await fromSVG(file).save(); // a page of the size of the drawing
const poster = await fromSVG(file, { pageSize: 'A4', margin: 36 }).save();
```

Shapes stay shapes and texts stay texts: the page is sharp at any size, and can be searched. Filters,
HTML (`foreignObject`) and texts along a path are left out (`SVG_PARTS_IGNORED` warning). Images outside
the drawing are never downloaded: give them in `images`. Texts use the standard PDF fonts closest to
those the drawing names, unless you give `fonts: { regular, bold, italic, boldItalic, code }`.

### Crop, resize and links

```ts
const bytes = await pdf(file)
  .crop({ margins: 20 }) // or { area: { x, y, width, height } }
  .resize({ size: 'A4' })
  .addLink({
    page: 1,
    area: { x: 72, y: 72, width: 100, height: 14 },
    to: { url: 'https://example.com' },
  })
  .save();
```

`crop` hides what it cuts and does not remove it: use `redact` for that. `resize` moves
annotations, form fields, links and bookmarks with the content.

### Text, images and shapes

```ts
const bytes = await pdf(file)
  .addText({ text: 'Approved', at: { x: 72, y: 72 }, size: 18, color: '#0a7d32' })
  .addImage({ image: logo, pages: '1', at: { x: 450, y: 36, width: 100 } })
  .addShape({
    shape: { type: 'rectangle', x: 60, y: 60, width: 200, height: 40 },
    stroke: '#ff0000',
  })
  .watermark({ text: 'CONFIDENTIAL', behind: true })
  .pageNumbers({ format: 'Page {page} of {total}', position: 'bottom-right' })
  .headerFooter({ header: { left: '{title}', right: '{date}' } })
  .save();
```

- Coordinates are points (1/72 inch) from the **top-left corner of the page as displayed**, y
  going down: the crop box and the page's rotation are taken into account, so `{ x: 0, y: 0 }` is
  the corner a reader sees at the top left. `at` is the top-left corner of the text or image.
- Text uses the 14 standard PDF fonts (`'Helvetica'` by default, `'Times-Roman'`, `'Courier'`…),
  which cover Western European characters only (Windows-1252). For other characters (Greek, Cyrillic, CJK, emoji…), pass a TrueType
  or OpenType font file: `font: { file: bytes }`. Only the glyphs used are embedded. A character
  the font cannot write fails with `INVALID_ARGUMENT`, naming it; nothing is replaced silently.
- Images: JPEG, PNG or WebP. The same image on many pages is stored once.
- Each drawing goes into its own content stream: the page's existing content is not rewritten,
  and `behind: true` (watermarks) draws under it.
- Defaults: text size 12, margin 36 points; watermark text size 60, rising at 45° (`rotate: -45`), opacity
  0.3.
- `rotate` turns text, watermarks and pages clockwise, in degrees.

## Reading a document

`openDocument()` reads a PDF without building a pipeline, e.g. for a viewer. The document lives in
a worker of its own, started by `openDocument` and stopped by `close()`, which frees all of its
memory. When workers are off or unavailable, it lives on the calling thread.

```ts
import { openDocument } from '@pdfbastion/core';

await using doc = await openDocument(file, { password }); // or call doc.close()
doc.pageCount;
const page = await doc.getPage(1); // { number, width, height, rotation }
const thumbnail = await page.render({ dpi: 72, format: 'webp' });
const text = await page.text(); // or page.text({ withPositions: true })
const hits = await doc.search('total due'); // [{ page, text, areas: one per line }]
const personal = await doc.findPersonalData(['email', 'iban']); // hits with their `detector`
const values = await doc.formValues(); // ready for fillForm(values)
const fields = await doc.formFields(); // name, type, value, options, widgets…
const notes = await doc.annotations({ pages: [1] }); // ids as removeAnnotations takes them
const files = await doc.attachments(); // [{ name, size }]; doc.attachment(name) gives the bytes
const outline = await doc.bookmarks(); // [{ title, page, children }]
const layers = await doc.layers(); // [{ id, name, visible, path }]
const labels = await doc.pageLabels(); // ['i', 'ii', '1', '2', 'A-1']
const info = await doc.info();
```

- **Search**: a string matches without regard to case, and any white space matches any white
  space, line breaks included. A `RegExp` is used as given.
- **Personal data**: the same detectors as `redact({ detect })`, on the page text only (not
  fields or metadata, which `redact` also cleans). Show the hits, then redact the chosen ones:
  `redact({ areas: hits.flatMap(({ page, areas }) => areas.map((area) => ({ page, area }))) })`.
- Every method takes `{ signal }` as its last argument. Giving up leaves the document open.
- **Annotations**: popups are left out (they only show their parent's text).
- **Engines**: PDFium opens the document; pdf-lib is loaded the first time the info, form,
  annotations, attachments, bookmarks, layers or page labels are read.
- **Abort**: a call's `signal` rejects it with `ABORTED`. The document stays open, and work already
  started in its worker finishes in the background.

## Workers

Terminal methods run in a worker pool: Web Workers in browsers, `worker_threads` in Node. The
calling thread only reads the inputs and receives the result, so a page stays responsive while
a large file is processed.

- Input bytes are sent to the worker without copying when they were read from a `Blob`, a stream
  or a file. An `ArrayBuffer` input is transferred: it is empty (detached) afterwards. A
  `Uint8Array` input is copied and stays usable.
- Aborting (`signal`) or exceeding `limits.timeoutMs` terminates the worker running the job, which
  frees all of its memory; the pool starts a new worker for the next job.
- Workers stay loaded between jobs and stop after `workers.idleTimeoutMs` (default 30 s) without
  work. At most `workers.max` run at once (default `min(cores - 1, 4)`); further jobs wait.
- The run happens on the calling thread when `configure({ workers: { enabled: false } })` is set,
  when the environment has no workers (or one fails to start: the `WORKERS_UNAVAILABLE` warning is
  reported), and when a step comes from a plugin registered with `use()` that the worker does not
  know: a plugin lives on the thread that registered it.

The worker script is `dist/worker.js`, loaded with
`new Worker(new URL('./worker.js', import.meta.url), { type: 'module' })`, a pattern Vite,
webpack and Rollup recognize. It knows core's operations only. The all-in-one `pdfbastion`
package ships its own worker script, with the official plugins (forms, annotate, secure,
optimize): with it, their operations run in workers too, mixed with core's in one run. Bundlers
emit both scripts; only `pdfbastion`'s is loaded by the pool, and `openDocument()` keeps core's.

## Recipes

`toRecipe()` turns a pipeline into JSON without file bytes or passwords: inputs are referenced
by id (`{ "$input": "input-2" }`), passwords by name (`{ "$secret": "input-1.password" }`).
`runRecipe` runs it, with the same result as the pipeline it came from. Recipes made by older versions
keep running.

```ts
import { runRecipe } from '@pdfbastion/core';

const recipe = pdf(main, { id: 'main' })
  .merge([{ input: annex, id: 'annex' }])
  .toRecipe();
const result = await runRecipe(recipe, { inputs: { main, annex }, secrets: {} });
```

## Configuration

```ts
import { configure } from '@pdfbastion/core';

configure({ limits: { maxPages: 2000, maxInputBytes: 100 * 1024 * 1024, timeoutMs: 30_000 } });
```

Each call changes only the settings it names; `undefined` gives a default back:
`configure({ limits: { timeoutMs: undefined } })`.

### WASM files

Rendering and image codecs use WASM: PDFium (4.6 MB, 2.1 MB gzip) and small PNG, JPEG and WebP
codecs (0.1–0.4 MB each). Each file loads the first time it is needed, once per worker. The
package ships them in `dist/wasm/`.

- **Node**: nothing to do; the files are read from the installed packages.
- **Bundlers**: the engines load their file with `new URL('x.wasm', import.meta.url)`, which Vite,
  webpack and Rollup emit as assets. Next.js (Turbopack or webpack) needs no configuration. Vite
  needs the settings below (checked with Vite 8, in `vite build` and in the dev server):

  ```ts
  // vite.config.ts
  export default defineConfig({
    optimizeDeps: {
      // Keep the engines next to their WASM files.
      exclude: ['@embedpdf/pdfium', '@jsquash/png', '@jsquash/jpeg', '@jsquash/webp'],
      // pdf-lib and fontkit are imported only by the worker, which the dev server does not scan,
      // and they have CommonJS dependencies. Start the entries with 'pdfbastion > ' when you
      // install the `pdfbastion` package.
      include: ['@pdfbastion/core > @cantoo/pdf-lib', '@pdfbastion/core > @cantoo/fontkit'],
    },
    worker: { format: 'es' }, // the worker loads its engines on demand
  });
  ```

- **Self-hosting**: copy `dist/wasm/` to your server and set
  `configure({ wasm: { baseUrl: '/assets/pdfbastion/' } })`.
- **Full control**: `configure({ wasm: { resolve: (asset) => urlOrBytes } })`, called with the
  file name (`pdfium.wasm`, `squoosh_png_bg.wasm`, `mozjpeg_enc.wasm`, `mozjpeg_dec.wasm`,
  `webp_enc_simd.wasm`, `webp_enc.wasm`, `webp_dec.wasm`). Workers ask the page for each file, so `resolve` runs on the
  thread that called `configure`.

Only these locations are read; a file that cannot be loaded fails with `ENGINE_LOAD_FAILED`.

## Errors

Every failure is a `PdfBastionError` with a stable `code` (`INVALID_ARGUMENT`,
`PASSWORD_REQUIRED`, `WRONG_PASSWORD`, `PAGE_OUT_OF_RANGE`, `LIMIT_EXCEEDED`, `ABORTED`…). Use
`isPdfBastionError(error, code)` to test it.

All error and warning codes, also in `ERROR_CODES` and `WARNING_CODES`, are explained in
[Errors and warnings](https://docs.pdfbastion.com/docs/concepts/errors).

## Plugins

`use(plugin)` registers a plugin. The plugin authoring types (`PdfBastionPlugin`,
`OperationDefinition`, `EngineAdapter`…) are `@beta`: they may change in any minor version, after
1.0 too, because they hand over the document objects of pdf-lib and PDFium. `use()` itself and the
official plugins are stable. All official packages must have the same version: `use()` refuses a
plugin of another one, and says what to install. An operation can
run in two phases on two engines (`finish: { engine, load }`), as `redact` does.

## Documentation

- [Concepts: the pipeline](https://docs.pdfbastion.com/docs/concepts/pipeline)
- [API reference](https://docs.pdfbastion.com/docs/api/core)

## License

MIT. `fromMarkdown()` contains [`markdown-it`](https://github.com/markdown-it/markdown-it) and what it
needs (MIT and BSD-2-Clause): see `dist/licenses/`. Dependencies: [`@cantoo/pdf-lib`](https://github.com/cantoo-scribe/pdf-lib) (MIT),
[`zod`](https://zod.dev) (MIT), [`@cantoo/fontkit`](https://github.com/cantoo-scribe/fontkit)
(MIT; dependencies brotli, dfa, fflate, restructure: MIT), loaded only to embed a font file, [`@embedpdf/pdfium`](https://github.com/embedpdf/embed-pdf-viewer)
(MIT; PDFium: Apache-2.0 / BSD-3-Clause), [jSquash](https://github.com/jamsinclair/jSquash)
`@jsquash/png`, `@jsquash/jpeg`, `@jsquash/webp` (Apache-2.0; codecs: PNG BSD-3-Clause, MozJPEG
IJG/BSD-3-Clause/zlib, libwebp BSD-3-Clause) and `wasm-feature-detect` (Apache-2.0). The license
texts of the WASM files are in `dist/wasm/licenses/`.
