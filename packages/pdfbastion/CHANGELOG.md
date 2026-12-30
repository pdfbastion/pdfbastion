# pdfbastion

## 1.4.0

### Minor Changes

- 75cb233: `checkAccessibility()` reports what makes a PDF hard to read with a screen reader, as far as a program can tell: title, language, tags, texts of pictures, order of titles, headers of tables, descriptions of form fields and scanned pages. It is not a certificate. `setMetadata()` takes the `language` of the document, and `info()` gives it. In the command line: `pdfbastion accessibility`.
- 4125045: `removeBlankPages()` removes the pages where nothing is seen, such as the empty backs of a scan: dust and the shadow of the edges of the sheet do not count, and a page in doubt is kept. `blankPages()` of an open document lists them first. In the command line: `pdfbastion remove-blank`, with `--list`.
- 09bcc46: PNG images without transparency are put in the PDF as they are in the file, after a check, instead of being decoded and compressed again. The pixels are the same. An A4 scan in black and white at 300 dpi takes a few milliseconds instead of half a second, and is about ten times smaller in the PDF.
- 2f9abcc: `toTables()` gives the tables of a PDF as the text of their cells, and `tableToCSV()` writes one for a spreadsheet, with the cells that would run as formulas neutralized. In a recipe, it is the new output `tables`. In the command line: `pdfbastion tables`.
- 1c6c6e8: TIFF files, with the new package `@pdfbastion/tiff`: after `use(tiffPlugin)`, `fromImages()` makes a page of each page of a scan or a fax. Operations that draw one image use the first page and give the warning `IMAGE_PAGES_IGNORED`. Plugins that read images may give several for one file, and operations read them with `readImages()`.

### Patch Changes

- Updated dependencies [75cb233]
- Updated dependencies [4125045]
- Updated dependencies [09bcc46]
- Updated dependencies [2f9abcc]
- Updated dependencies [1c6c6e8]
  - @pdfbastion/core@1.4.0
  - @pdfbastion/annotate@1.4.0
  - @pdfbastion/compare@1.4.0
  - @pdfbastion/forms@1.4.0
  - @pdfbastion/optimize@1.4.0
  - @pdfbastion/secure@1.4.0

## 1.3.0

### Minor Changes

- 0dfb651: `fromSVG()` makes a PDF from an SVG drawing: shapes, gradients, patterns, clips, masks and texts stay what they are, sharp at any size. Nothing is downloaded, and what a PDF cannot hold (filters, HTML) is left out with the new `SVG_PARTS_IGNORED` warning.
  
  On the command line: `pdfbastion create plan.svg -o plan.pdf`.
- 94ac699: `grayscale()` turns every color of a PDF into a gray level: text, drawings, gradients, pictures, annotations and form fields. Text stays text.
  
  On the command line: `pdfbastion grayscale flyer.pdf -o gray.pdf`.
- 2f4a39d: HEIC photos: with the new package `@pdfbastion/heic` and `use(heicPlugin)`, every operation that takes an image accepts those of iPhones and iPads. They are turned upright and converted to sRGB, on the device. The package is separate because its decoder, libheif, is large and under LGPL-3.0.
  
  For plugin authors (beta): a plugin can read other picture formats, with `images`.
- 4cd1242: `redact({ detect })` and `findPersonalData()` find the numbers of six more countries: `es-dni` and `es-nie` (Spain), `pt-nif` (Portugal), `br-cpf` (Brazil), `de-steuer-id` (Germany), `gb-nino` (United Kingdom) and `us-ssn` (United States).
- f3bfdd2: Signatures can hold the date of a timestamp authority (PAdES, level B-T). Give `addSignature()` a `timestamp` function that carries the request to the authority of your choice (RFC 3161): the library never goes online itself, and the request holds nothing of the document. The answer is checked before it goes in the file.
  
  `verifySignatures()` and `pdfbastion verify` report the `timestamp` of a signature, and whether it leads to an authority you trust.
  
  A new error code, `TIMESTAMP_FAILED`, says that the function failed or that its answer is not a timestamp of this signature.
- 8e20937: `toMarkdown()` gives the text of a PDF with its structure: titles, paragraphs, lists, tables, links, bold and italic. It follows the tags of the document when it has some, and works the structure out from the layout otherwise. Page numbers are left out, repeated headers are written once, and what goes on to the next page is put back together.
  
  On the command line: `pdfbastion text report.pdf --markdown -o report.md`.

### Patch Changes

- Updated dependencies [0dfb651]
- Updated dependencies [94ac699]
- Updated dependencies [2f4a39d]
- Updated dependencies [4cd1242]
- Updated dependencies [f3bfdd2]
- Updated dependencies [8e20937]
  - @pdfbastion/core@1.3.0
  - @pdfbastion/optimize@1.3.0
  - @pdfbastion/secure@1.3.0
  - @pdfbastion/annotate@1.3.0
  - @pdfbastion/compare@1.3.0
  - @pdfbastion/forms@1.3.0

## 1.2.1

### Patch Changes

- 37d2481: A font file that cannot be used, such as one made of pictures only, fails with `INVALID_INPUT` instead of `INTERNAL`.
- Updated dependencies [37d2481]
  - @pdfbastion/core@1.2.1
  - @pdfbastion/annotate@1.2.1
  - @pdfbastion/compare@1.2.1
  - @pdfbastion/forms@1.2.1
  - @pdfbastion/optimize@1.2.1
  - @pdfbastion/secure@1.2.1

## 1.2.0

### Minor Changes

- b5966c9: `fromMarkdown()` and `fromText()` make a PDF from a text. Markdown keeps its headings, as bookmarks too, its emphasis, links, lists, quotes, code and tables, and the images you give. Nothing is downloaded. The source is a file, or the text itself as `{ text }`, and any step can follow.
  
  On the command line: `pdfbastion create notes.md -o notes.pdf`.
  
  New warnings: `CHARACTERS_REPLACED`, `HTML_IGNORED` and `IMAGE_NOT_INCLUDED`.

### Patch Changes

- 3349065: Font files that cannot be reduced to the characters used, such as the Courier New of macOS, are embedded whole. `addText({ font: { file } })` used to fail with `INTERNAL`.
- Updated dependencies [b5966c9]
- Updated dependencies [3349065]
  - @pdfbastion/core@1.2.0
  - @pdfbastion/annotate@1.2.0
  - @pdfbastion/compare@1.2.0
  - @pdfbastion/forms@1.2.0
  - @pdfbastion/optimize@1.2.0
  - @pdfbastion/secure@1.2.0

## 1.1.0

### Minor Changes

- 8c018f0: `addSignature()` signs a PDF with a certificate, in the PAdES format. The signer is a `.p12` or `.pfx` file with its password, or a function that asks a card or a signing service. It signs an empty field of the document or a new one, with or without a name or an image on the page, and keeps the signatures the file already has.
  
  On the command line: `pdfbastion sign contract.pdf --p12 ann.p12 -o signed.pdf`.
  
  A new error code, `SIGNER_FAILED`, says that the function of the signer failed.

### Patch Changes

- d406fd0: Files saved with `save({ incremental: true })` keep their digital signatures valid in Adobe Acrobat. When the file listed its objects in a stream, as most files do today, the changes were added with a table instead: Acrobat then called the signatures invalid, although nothing signed had changed.
  
  The docs now say which changes Acrobat accepts after signing: filled fields, comments and more signatures, but not text or drawings on a page.
- Updated dependencies [8c018f0]
- Updated dependencies [d406fd0]
  - @pdfbastion/core@1.1.0
  - @pdfbastion/secure@1.1.0
  - @pdfbastion/annotate@1.1.0
  - @pdfbastion/compare@1.1.0
  - @pdfbastion/forms@1.1.0
  - @pdfbastion/optimize@1.1.0

## 1.0.0

### Major Changes

- 4433e33: **Breaking:** `formFields()` and `formValues()` give values whose shape depends on the type of the field only. A dropdown where nothing is chosen reads `null`, as radio buttons do, and is left out of `formValues()`: it used to read `[]`. A list box always reads a list: with a single choice, it used to read a string.
  
  `fillForm()` takes `null` to clear a field of any type. Radio buttons could not be cleared before.
- 7aff71d: The API is stable: code written for 1.0 keeps working until 2.0. The docs say [what a new version may change](https://docs.pdfbastion.com/docs/concepts/versions), and how to [move from 0.x](https://docs.pdfbastion.com/docs/upgrade).

### Patch Changes

- Updated dependencies [4433e33]
- Updated dependencies [7aff71d]
  - @pdfbastion/core@1.0.0
  - @pdfbastion/forms@1.0.0
  - @pdfbastion/annotate@1.0.0
  - @pdfbastion/secure@1.0.0
  - @pdfbastion/optimize@1.0.0
  - @pdfbastion/compare@1.0.0

## 0.8.0

### Minor Changes

- b34bb3e: `formFields()` says more about each field, enough to show the form over the page:
  
  - `widgets`: every place the field is shown, with its `page`, its `area` and, for radio buttons, the `option` it selects.
  - `multiline` and `maxLength` for text fields.
  
  `page` and `area` do not change: they are those of the first widget.

### Patch Changes

- 1091215: Files whose list of pages is damaged, but that still open:
  
  - `verifySignatures()` checks their signatures instead of failing with `INTERNAL`. The report has no `page` then.
  - The other functions fail with `CORRUPT_FILE` instead of `INTERNAL`, and the message names `repair()`.
  - `repair()` rebuilds the list, with the `REPAIR_INCOMPLETE` warning.
- Updated dependencies [1091215]
- Updated dependencies [b34bb3e]
  - @pdfbastion/core@0.8.0
  - @pdfbastion/secure@0.8.0
  - @pdfbastion/annotate@0.8.0
  - @pdfbastion/compare@0.8.0
  - @pdfbastion/forms@0.8.0
  - @pdfbastion/optimize@0.8.0

## 0.7.1

### Patch Changes

- 022ae51: Fix two defects of `redact({ areas })`:
  
  - **Text left under an area on a scan read by OCR.** When an area covered a word of the picture but stopped above the bottom of its line, the picture was painted but the hidden text could stay in the file, where it could still be searched and copied. The text under an area is now always removed, and checked: `redact()` fails rather than save a file where some is left. If you redacted scans by area with an earlier version, redact the original files again.
  - An area with no text under it (an empty part of a page, a picture, a blank page) no longer fails with `INTERNAL`: the box is drawn.
- Updated dependencies [022ae51]
  - @pdfbastion/core@0.7.1
  - @pdfbastion/secure@0.7.1
  - @pdfbastion/annotate@0.7.1
  - @pdfbastion/compare@0.7.1
  - @pdfbastion/forms@0.7.1
  - @pdfbastion/optimize@0.7.1

## 0.7.0

### Minor Changes

- 40b892b: `repair()` reads files cut before their catalog or the list of their pages, which many programs write last: they used to fail with `CORRUPT_FILE`. The pages are found one by one. Their order is then a guess, and the `REPAIR_INCOMPLETE` warning says to check it.

### Patch Changes

- Updated dependencies [40b892b]
  - @pdfbastion/core@0.7.0
  - @pdfbastion/annotate@0.7.0
  - @pdfbastion/compare@0.7.0
  - @pdfbastion/forms@0.7.0
  - @pdfbastion/optimize@0.7.0
  - @pdfbastion/secure@0.7.0

## 0.6.0

### Minor Changes

- a1a6fa1: `configure()` gives a default back for a setting that is explicitly `undefined`: `configure({ limits: { timeoutMs: undefined } })` removes a timeout. It used to be ignored.
- 579c9c0: `setMetadata({ keywords })` keeps keywords of several words apart: `['annual report', 'finance']` used to be read back as three keywords. They are now separated by commas in the file.
- 2ab1edc: **Breaking:** `merge()` asks for the owner password of an added file that opens without a password but restricts changes, and fails with `PASSWORD_REQUIRED` without it, as every other operation does for the first file. It used to add the pages and drop the restrictions. Pass the password with the file: `merge([{ input: annex, password: 'secret' }])`.
- a1a6fa1: An encrypted file can be read after other steps: `pdf(file, { password }).rotate({ degrees: 90 }).toText()` no longer asks for `unlock()`, as no PDF is given back. The same goes for `toImages()`, `extractImages()` and `info()`. Saving still needs `unlock()` or `protect()`.
- 579c9c0: `repair()` reads files cut before their end, for example by an interrupted download: it used to fail with `CORRUPT_FILE`. It keeps the pages that are left and gives the new `REPAIR_INCOMPLETE` warning, which says how many. An encrypted file that was cut is still refused, since what is left cannot be decrypted.
- a1a6fa1: `split(…).saveAll()` takes the options of `save()`: `deterministic`, `linearize` and `keepJavaScript`.
- a1a6fa1: `verifySignatures()` takes the password with the file, as `compare()` does: `verifySignatures({ input, password })`. The `password` option still works.

### Patch Changes

- Updated dependencies [a1a6fa1]
- Updated dependencies [579c9c0]
- Updated dependencies [2ab1edc]
- Updated dependencies [abe242b]
- Updated dependencies [a1a6fa1]
- Updated dependencies [579c9c0]
- Updated dependencies [a1a6fa1]
- Updated dependencies [a1a6fa1]
  - @pdfbastion/core@0.6.0
  - @pdfbastion/secure@0.6.0
  - @pdfbastion/annotate@0.6.0
  - @pdfbastion/compare@0.6.0
  - @pdfbastion/forms@0.6.0
  - @pdfbastion/optimize@0.6.0

## 0.5.0

### Minor Changes

- f4481dc: **Breaking, without an error:** `rotate` in `addText()` and `watermark()` now turns clockwise, as `rotate()` does for pages and as in CSS. Change the sign of the angles you pass: `rotate: 45` becomes `rotate: -45`. Watermarks without `rotate` look the same as before.
- 45c762a: `crop()`, `resize()` and `addLink()` now work: cut the margins of pages or keep an area, change the paper size with everything placed on it, and add links to web addresses or pages. `crop()` takes `{ area }` or `{ margins }`.
  
  Removed: `grayscale()`, which always failed.
- b95fa53: **Breaking:** Node.js 22 or later is required. Node.js 20 has had no security updates since April 2026. The tests now run on Node.js 22 as well as on the current version.
- 42cc827: **Breaking:** one name for each thing in the API.
  
  - Areas of a page are `area` and `areas` everywhere: `redact({ areas: [{ page, area }] })` (was `rect`), form fields and annotations that are read (was `rect`), text runs (was `box`), search and personal data hits (was `boxes`), and `compare()` results (was `regions`, also in `pdfbastion compare --json`).
  - `extract(pages)` is now `extractPages(pages)`.
  - `addAnnotation(a, b)` and `addFormField(a, b)` are now `addAnnotations([a, b])` and `addFormFields([a, b])`.
  - `pageNumbers({ startAt })` is now `start`, `sanitize({ embeddedFiles })` is now `attachments`, and `signVisual({ page })` is now `pages`, which takes any page selection.
  - An open document is read with `doc.formFields()`, `doc.formValues()`, `doc.annotations({ pages })`, `doc.attachments()` and `doc.attachment(name)`. All its methods accept `signal`. `onProgress` and `onWarning`, which they never called, are no longer accepted.
  - The error `FIELD_EXISTS` is now `FORM_FIELD_EXISTS`, and the type `PiiDetector` is now `PersonalDataType`.
- b411d0c: `use()` refuses an official plugin whose version is not the one of `@pdfbastion/core`, and says what to install. The mix used to fail later, with an error about PDFium.
  
  **Breaking, types only:** the names that stood for nothing are gone: engines `'qpdf'`, `'image'` and `'js'` from `EngineId`, and `'qpdf.wasm'` from `WasmAsset`, which now lists the real files. The types to write a plugin stay `@beta`: they may change in any minor version, after 1.0 too.
- 36e263a: Recipes are now in version 2 of the format, with the new names. Recipes made by PDF Bastion 0.1 to 0.4 (version 1) keep running, in `runRecipe()` and `pdfbastion run`: they are converted when they are read, the direction of rotation included. A recipe of version 2 does not run on 0.4 or older.
- 2b750be: **Breaking:** stricter options and clearer errors.
  
  - Unknown options are refused with `INVALID_ARGUMENT` everywhere, as operations already did: `save()`, `saveAll()`, `toImages()`, `toText()`, `extractImages()`, `info()`, `pdf()`, `openDocument()` and its methods, `runRecipe()`, `compare()`, `verifySignatures()` and `exportXfdf()`. `save({ incremantal: true })` used to ignore the mistake.
  - Saving an encrypted file without `unlock()` or `protect()` fails with `ENCRYPTION_CHOICE_REQUIRED` instead of `INVALID_ARGUMENT`.
  - A wrong option of `toImages()` and the other methods, and `protect()`, `redact()` or `sanitize()` where they cannot apply, fail with `INVALID_ARGUMENT` instead of `INVALID_RECIPE`, which is now only for recipes that cannot be read.
  - `redact()` with an area on a page that does not exist fails with `PAGE_OUT_OF_RANGE`, like every other operation, instead of `INVALID_ARGUMENT`.
  - Messages name the option and say what it must be: `"degrees" must be 90, 180, 270, -90, -180 or -270`, `unknown option "page"`, where they used to say `Invalid input`.
- bf49716: Warnings have an official list, like errors: `WARNING_CODES` and the type `WarningCode`, which `warning.code` now uses instead of `string`. A new warning, `JAVASCRIPT_REMOVED`, says when saving removed the JavaScript of a document, so a form that stops calculating is no longer a surprise. The documentation explains every error and every warning.

### Patch Changes

- d0d0ed9: Fix `duplicate()`: drawing on a page no longer draws on its copy too.
- 40a8527: Fix `flattenForm()` for fields whose appearance is not the size of the field, as some tools write them: they are drawn where readers show them.
- 29ae062: The error for HEIC and AVIF images no longer asks for a plugin that does not exist: it says to convert the image to JPEG, PNG or WebP. The documentation now has a page to move from 0.4 to 0.5, and says that `sanitize()` keeps links unless `links: true`.
- 3928a14: Fix `repair()` as the last step: JavaScript is now removed from the saved file, as everywhere else, unless `keepJavaScript` is set.
- Updated dependencies [f4481dc]
- Updated dependencies [45c762a]
- Updated dependencies [d0d0ed9]
- Updated dependencies [40a8527]
- Updated dependencies [29ae062]
- Updated dependencies [b95fa53]
- Updated dependencies [42cc827]
- Updated dependencies [b411d0c]
- Updated dependencies [36e263a]
- Updated dependencies [3928a14]
- Updated dependencies [2b750be]
- Updated dependencies [bf49716]
  - @pdfbastion/core@0.5.0
  - @pdfbastion/forms@0.5.0
  - @pdfbastion/annotate@0.5.0
  - @pdfbastion/secure@0.5.0
  - @pdfbastion/optimize@0.5.0
  - @pdfbastion/compare@0.5.0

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
