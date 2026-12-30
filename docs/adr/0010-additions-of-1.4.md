# 0010. Additions of 1.4

- Status: Proposed
- Date: 2026-12-30

## Context

Two needs: scans that arrive as TIFF files or with blank pages in them, and documents whose content someone wants to use or check. Nothing here breaks the stable API. The contract of image converters changes, which is beta.

## Decision

### TIFF: a plugin, and converters that give several images

```ts
import { tiffPlugin } from '@pdfbastion/tiff';

use(tiffPlugin);

const scan = await fromImages(['scan.tif'], { pageSize: 'A4' }).save();
```

- **A package of its own**, on `@imgalchemy/core` (MIT, 1.0.1 at least). It installs about 25 MB, mostly codecs that TIFF does not use, so it is neither in `pdfbastion` nor in the command line.
- A converter may now answer, for each file, **one image or a list of images**. Those that give one, HEIC first, do not change.
- `fromImages()` makes one page of each image, in order. `limits.maxPages` applies to them.
- Operations that take one image (`addImage()`, `watermark()`, `signVisual()`, `addSignature()`) use the first, with a new warning, `IMAGE_PAGES_IGNORED`.
- Between threads and inside a run, an image input holds a list. Operations read it with a new `readImages()` of their context; `readInput()` gives the first and warns. The recipe does not change: a TIFF file is still one input.
- **All or nothing.** When a page cannot be read, the file is refused with `CORRUPT_FILE`. A document that misses pages must not pass for a complete one.
- Pages in black and white become PNG, the others JPEG. They are read one after the other, to hold one decoded page at a time.

### `removeBlankPages()`

```ts
await pdf(scan).removeBlankPages().save();
const blank = await doc.blankPages(); // [2, 4]
```

- A page is blank when nothing is seen once it is drawn, apart from specks and the shadow of the edges of a scan. A page with a form field or a comment is never blank.
- `blankPages()` of an open document gives the same list without changing anything, so that a person can check it first.
- When every page is blank the run fails with `INVALID_INPUT`: a PDF needs a page.

### `toTables()`

```ts
const tables = await pdf(file).toTables({ pages: '1-3' });
// [{ page: 1, rows: [['Item', 'Price'], ['Paper', '1 234,50']] }]
const csv = tableToCSV(tables[0], { separator: ';' });
```

- The tables `toMarkdown()` finds, as text in rows and cells. Values are not turned into numbers: `1 234,50` depends on the language.
- In a recipe it is a new kind of output, `tables`: unlike Markdown, the result is not a text.
- `tableToCSV()` can neutralize cells that a spreadsheet would run as formulas, and does so by default.
- As with `toMarkdown()`, the result is a guess on documents without tags, outside what semver protects.

### `checkAccessibility()`

```ts
const report = await checkAccessibility(file);
// { issues: [{ rule: 'image-alt', page: 3 }, { rule: 'language' }], checked: [...] }
```

- Reads what a program can tell: title, language, tags, text of images, order of titles, headers of tables, names of form fields, scanned pages without text.
- **It is not a certificate.** It never says that a document is accessible or follows PDF/UA: whether a description is a good one takes a person.
- `setMetadata()` gets `language`, the most common issue and the simplest to correct.

## Consequences

- 11 packages instead of 10. The first version of `@pdfbastion/tiff` must be published by hand, and its trusted publisher added, before the release is merged.
- CMYK TIFF files are refused until `@imgalchemy/core` reads them.
- Each page of a black and white scan now takes about 0.7 s to go in the PDF, against 0.2 s to be read: `fromImages()` should be made faster on such images.

## Alternatives considered

- **Only the first page of a TIFF file**: the contract would not change, but pages would be lost.
- **Turning the file into several inputs of the recipe**: its inputs would no longer be those given by the caller.
- **TIFF in `@pdfbastion/core`**: 25 MB more for everyone.
- **Word or Excel files**: outside the scope of the project. Rows and CSV open in every spreadsheet.
- **PDF/A or PDF/UA output**: a promise of conformity that a partial conversion cannot keep.
