# @pdfbastion/secure

## 1.4.0

### Patch Changes

- Updated dependencies [75cb233]
- Updated dependencies [4125045]
- Updated dependencies [09bcc46]
- Updated dependencies [2f9abcc]
- Updated dependencies [1c6c6e8]
  - @pdfbastion/core@1.4.0

## 1.3.0

### Minor Changes

- 4cd1242: `redact({ detect })` and `findPersonalData()` find the numbers of six more countries: `es-dni` and `es-nie` (Spain), `pt-nif` (Portugal), `br-cpf` (Brazil), `de-steuer-id` (Germany), `gb-nino` (United Kingdom) and `us-ssn` (United States).
- f3bfdd2: Signatures can hold the date of a timestamp authority (PAdES, level B-T). Give `addSignature()` a `timestamp` function that carries the request to the authority of your choice (RFC 3161): the library never goes online itself, and the request holds nothing of the document. The answer is checked before it goes in the file.
  
  `verifySignatures()` and `pdfbastion verify` report the `timestamp` of a signature, and whether it leads to an authority you trust.
  
  A new error code, `TIMESTAMP_FAILED`, says that the function failed or that its answer is not a timestamp of this signature.

### Patch Changes

- Updated dependencies [0dfb651]
- Updated dependencies [94ac699]
- Updated dependencies [2f4a39d]
- Updated dependencies [4cd1242]
- Updated dependencies [f3bfdd2]
- Updated dependencies [8e20937]
  - @pdfbastion/core@1.3.0

## 1.2.1

### Patch Changes

- Updated dependencies [37d2481]
  - @pdfbastion/core@1.2.1

## 1.2.0

### Patch Changes

- Updated dependencies [b5966c9]
- Updated dependencies [3349065]
  - @pdfbastion/core@1.2.0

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

## 1.0.0

### Major Changes

- 7aff71d: The API is stable: code written for 1.0 keeps working until 2.0. The docs say [what a new version may change](https://docs.pdfbastion.com/docs/concepts/versions), and how to [move from 0.x](https://docs.pdfbastion.com/docs/upgrade).

### Patch Changes

- Updated dependencies [4433e33]
- Updated dependencies [7aff71d]
  - @pdfbastion/core@1.0.0

## 0.8.0

### Patch Changes

- 1091215: Files whose list of pages is damaged, but that still open:
  
  - `verifySignatures()` checks their signatures instead of failing with `INTERNAL`. The report has no `page` then.
  - The other functions fail with `CORRUPT_FILE` instead of `INTERNAL`, and the message names `repair()`.
  - `repair()` rebuilds the list, with the `REPAIR_INCOMPLETE` warning.
- Updated dependencies [1091215]
- Updated dependencies [b34bb3e]
  - @pdfbastion/core@0.8.0

## 0.7.1

### Patch Changes

- 022ae51: Fix two defects of `redact({ areas })`:
  
  - **Text left under an area on a scan read by OCR.** When an area covered a word of the picture but stopped above the bottom of its line, the picture was painted but the hidden text could stay in the file, where it could still be searched and copied. The text under an area is now always removed, and checked: `redact()` fails rather than save a file where some is left. If you redacted scans by area with an earlier version, redact the original files again.
  - An area with no text under it (an empty part of a page, a picture, a blank page) no longer fails with `INTERNAL`: the box is drawn.
- Updated dependencies [022ae51]
  - @pdfbastion/core@0.7.1

## 0.7.0

### Patch Changes

- Updated dependencies [40b892b]
  - @pdfbastion/core@0.7.0

## 0.6.0

### Minor Changes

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
- 2b750be: **Breaking:** stricter options and clearer errors.
  
  - Unknown options are refused with `INVALID_ARGUMENT` everywhere, as operations already did: `save()`, `saveAll()`, `toImages()`, `toText()`, `extractImages()`, `info()`, `pdf()`, `openDocument()` and its methods, `runRecipe()`, `compare()`, `verifySignatures()` and `exportXfdf()`. `save({ incremantal: true })` used to ignore the mistake.
  - Saving an encrypted file without `unlock()` or `protect()` fails with `ENCRYPTION_CHOICE_REQUIRED` instead of `INVALID_ARGUMENT`.
  - A wrong option of `toImages()` and the other methods, and `protect()`, `redact()` or `sanitize()` where they cannot apply, fail with `INVALID_ARGUMENT` instead of `INVALID_RECIPE`, which is now only for recipes that cannot be read.
  - `redact()` with an area on a page that does not exist fails with `PAGE_OUT_OF_RANGE`, like every other operation, instead of `INVALID_ARGUMENT`.
  - Messages name the option and say what it must be: `"degrees" must be 90, 180, 270, -90, -180 or -270`, `unknown option "page"`, where they used to say `Invalid input`.

### Patch Changes

- Updated dependencies [f4481dc]
- Updated dependencies [45c762a]
- Updated dependencies [d0d0ed9]
- Updated dependencies [29ae062]
- Updated dependencies [b95fa53]
- Updated dependencies [42cc827]
- Updated dependencies [b411d0c]
- Updated dependencies [36e263a]
- Updated dependencies [3928a14]
- Updated dependencies [2b750be]
- Updated dependencies [bf49716]
  - @pdfbastion/core@0.5.0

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
