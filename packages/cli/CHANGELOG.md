# @pdfbastion/cli

## 1.4.0

### Minor Changes

- 75cb233: `checkAccessibility()` reports what makes a PDF hard to read with a screen reader, as far as a program can tell: title, language, tags, texts of pictures, order of titles, headers of tables, descriptions of form fields and scanned pages. It is not a certificate. `setMetadata()` takes the `language` of the document, and `info()` gives it. In the command line: `pdfbastion accessibility`.
- 4125045: `removeBlankPages()` removes the pages where nothing is seen, such as the empty backs of a scan: dust and the shadow of the edges of the sheet do not count, and a page in doubt is kept. `blankPages()` of an open document lists them first. In the command line: `pdfbastion remove-blank`, with `--list`.
- 2f9abcc: `toTables()` gives the tables of a PDF as the text of their cells, and `tableToCSV()` writes one for a spreadsheet, with the cells that would run as formulas neutralized. In a recipe, it is the new output `tables`. In the command line: `pdfbastion tables`.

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
  - @pdfbastion/ocr@1.4.0
  - @pdfbastion/optimize@1.4.0
  - @pdfbastion/secure@1.4.0

## 1.3.0

### Minor Changes

- 0dfb651: `fromSVG()` makes a PDF from an SVG drawing: shapes, gradients, patterns, clips, masks and texts stay what they are, sharp at any size. Nothing is downloaded, and what a PDF cannot hold (filters, HTML) is left out with the new `SVG_PARTS_IGNORED` warning.
  
  On the command line: `pdfbastion create plan.svg -o plan.pdf`.
- 94ac699: `grayscale()` turns every color of a PDF into a gray level: text, drawings, gradients, pictures, annotations and form fields. Text stays text.
  
  On the command line: `pdfbastion grayscale flyer.pdf -o gray.pdf`.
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
  - @pdfbastion/ocr@1.3.0

## 1.2.1

### Patch Changes

- Updated dependencies [37d2481]
  - @pdfbastion/core@1.2.1
  - @pdfbastion/annotate@1.2.1
  - @pdfbastion/compare@1.2.1
  - @pdfbastion/forms@1.2.1
  - @pdfbastion/ocr@1.2.1
  - @pdfbastion/optimize@1.2.1
  - @pdfbastion/secure@1.2.1

## 1.2.0

### Minor Changes

- b5966c9: `fromMarkdown()` and `fromText()` make a PDF from a text. Markdown keeps its headings, as bookmarks too, its emphasis, links, lists, quotes, code and tables, and the images you give. Nothing is downloaded. The source is a file, or the text itself as `{ text }`, and any step can follow.
  
  On the command line: `pdfbastion create notes.md -o notes.pdf`.
  
  New warnings: `CHARACTERS_REPLACED`, `HTML_IGNORED` and `IMAGE_NOT_INCLUDED`.

### Patch Changes

- Updated dependencies [b5966c9]
- Updated dependencies [3349065]
  - @pdfbastion/core@1.2.0
  - @pdfbastion/annotate@1.2.0
  - @pdfbastion/compare@1.2.0
  - @pdfbastion/forms@1.2.0
  - @pdfbastion/ocr@1.2.0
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
  - @pdfbastion/ocr@1.1.0
  - @pdfbastion/optimize@1.1.0

## 1.0.0

### Major Changes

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
  - @pdfbastion/ocr@1.0.0

## 0.8.0

### Patch Changes

- Updated dependencies [1091215]
- Updated dependencies [b34bb3e]
  - @pdfbastion/core@0.8.0
  - @pdfbastion/secure@0.8.0
  - @pdfbastion/annotate@0.8.0
  - @pdfbastion/compare@0.8.0
  - @pdfbastion/forms@0.8.0
  - @pdfbastion/ocr@0.8.0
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
  - @pdfbastion/ocr@0.7.1
  - @pdfbastion/optimize@0.7.1

## 0.7.0

### Minor Changes

- ea10dfd: New commands: `protect` and `unlock`, `compress`, `repair`, `text`, and `images`, which draws the pages or takes out the images inside a PDF with `--extract`. They needed a recipe before.

### Patch Changes

- Updated dependencies [40b892b]
  - @pdfbastion/core@0.7.0
  - @pdfbastion/annotate@0.7.0
  - @pdfbastion/compare@0.7.0
  - @pdfbastion/forms@0.7.0
  - @pdfbastion/ocr@0.7.0
  - @pdfbastion/optimize@0.7.0
  - @pdfbastion/secure@0.7.0

## 0.6.0

### Minor Changes

- cade625: `merge`, `split`, `rotate`, `redact`, `ocr` and `xfdf import` take `--unlock`, which saves the result without the encryption of the input. `--password` alone always failed in these commands, with no way to go on; the error now says to add `--unlock`.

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
  - @pdfbastion/ocr@0.6.0
  - @pdfbastion/optimize@0.6.0

## 0.5.0

### Minor Changes

- b95fa53: **Breaking:** Node.js 22 or later is required. Node.js 20 has had no security updates since April 2026. The tests now run on Node.js 22 as well as on the current version.
- 42cc827: **Breaking:** one name for each thing in the API.
  
  - Areas of a page are `area` and `areas` everywhere: `redact({ areas: [{ page, area }] })` (was `rect`), form fields and annotations that are read (was `rect`), text runs (was `box`), search and personal data hits (was `boxes`), and `compare()` results (was `regions`, also in `pdfbastion compare --json`).
  - `extract(pages)` is now `extractPages(pages)`.
  - `addAnnotation(a, b)` and `addFormField(a, b)` are now `addAnnotations([a, b])` and `addFormFields([a, b])`.
  - `pageNumbers({ startAt })` is now `start`, `sanitize({ embeddedFiles })` is now `attachments`, and `signVisual({ page })` is now `pages`, which takes any page selection.
  - An open document is read with `doc.formFields()`, `doc.formValues()`, `doc.annotations({ pages })`, `doc.attachments()` and `doc.attachment(name)`. All its methods accept `signal`. `onProgress` and `onWarning`, which they never called, are no longer accepted.
  - The error `FIELD_EXISTS` is now `FORM_FIELD_EXISTS`, and the type `PiiDetector` is now `PersonalDataType`.
- 36e263a: Recipes are now in version 2 of the format, with the new names. Recipes made by PDF Bastion 0.1 to 0.4 (version 1) keep running, in `runRecipe()` and `pdfbastion run`: they are converted when they are read, the direction of rotation included. A recipe of version 2 does not run on 0.4 or older.
- bf49716: Warnings have an official list, like errors: `WARNING_CODES` and the type `WarningCode`, which `warning.code` now uses instead of `string`. A new warning, `JAVASCRIPT_REMOVED`, says when saving removed the JavaScript of a document, so a form that stops calculating is no longer a surprise. The documentation explains every error and every warning.

### Patch Changes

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
  - @pdfbastion/ocr@0.5.0

## 0.4.0

### Minor Changes

- 3530c3c: `pdfbastion ocr scan.pdf --language fra.traineddata -o searchable.pdf` makes scanned pages searchable. Recipes with an `ocr` step run too.

### Patch Changes

- Updated dependencies [04b2f8c]
  - @pdfbastion/ocr@0.4.0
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

### Minor Changes

- f0c8db4: Add `doc.layers()`, which lists the layers of a document with their groups and whether they show, and
  `setLayers({ show, hide })`, which chooses the ones shown when the file is opened and in `toImages()`.
  Hidden content stays in the file: `sanitize()` removes it. `pdfbastion info` lists the layers.
  
  `sanitize()` now also removes the layers that hide themselves on screen through an automatic state.
- 1b23d73: Add `save({ linearize: true })`, which orders the file so that a reader can show its first page before
  the rest is downloaded ("fast web view"). On the command line: `--linearize` on `merge`, `rotate`,
  `redact` and `xfdf import`.
- 658fca0: Add `setPageLabels(ranges)`, which sets the page numbers readers show next to the pages (i, ii, 1, 2,
  A-1), and `doc.pageLabels()`, which reads them. `pdfbastion info` shows them when they differ from
  1, 2, 3…
- 161c6a9: Exchange annotations with other PDF applications through XFDF files: `exportXfdf(file)` writes them,
  `importXfdf({ xfdf })` adds them to a document and draws each one. Authors, dates and answers are
  kept, and an annotation imported again replaces the one of the same name. On the command line:
  `pdfbastion xfdf export` and `pdfbastion xfdf import`.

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
