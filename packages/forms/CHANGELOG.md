# @pdfbastion/forms

## 1.4.0

### Patch Changes

- Updated dependencies [75cb233]
- Updated dependencies [4125045]
- Updated dependencies [09bcc46]
- Updated dependencies [2f9abcc]
- Updated dependencies [1c6c6e8]
  - @pdfbastion/core@1.4.0

## 1.3.0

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

### Patch Changes

- Updated dependencies [8c018f0]
- Updated dependencies [d406fd0]
  - @pdfbastion/core@1.1.0

## 1.0.0

### Major Changes

- 4433e33: **Breaking:** `formFields()` and `formValues()` give values whose shape depends on the type of the field only. A dropdown where nothing is chosen reads `null`, as radio buttons do, and is left out of `formValues()`: it used to read `[]`. A list box always reads a list: with a single choice, it used to read a string.
  
  `fillForm()` takes `null` to clear a field of any type. Radio buttons could not be cleared before.
- 7aff71d: The API is stable: code written for 1.0 keeps working until 2.0. The docs say [what a new version may change](https://docs.pdfbastion.com/docs/concepts/versions), and how to [move from 0.x](https://docs.pdfbastion.com/docs/upgrade).

### Patch Changes

- Updated dependencies [4433e33]
- Updated dependencies [7aff71d]
  - @pdfbastion/core@1.0.0

## 0.8.0

### Patch Changes

- Updated dependencies [1091215]
- Updated dependencies [b34bb3e]
  - @pdfbastion/core@0.8.0

## 0.7.1

### Patch Changes

- Updated dependencies [022ae51]
  - @pdfbastion/core@0.7.1

## 0.7.0

### Patch Changes

- Updated dependencies [40b892b]
  - @pdfbastion/core@0.7.0

## 0.6.0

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

- 40a8527: Fix `flattenForm()` for fields whose appearance is not the size of the field, as some tools write them: they are drawn where readers show them.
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

- Updated dependencies [0ad0feb]
  - @pdfbastion/core@0.3.1

## 0.3.0

### Patch Changes

- Updated dependencies [f0c8db4]
- Updated dependencies [1b23d73]
- Updated dependencies [658fca0]
- Updated dependencies [161c6a9]
  - @pdfbastion/core@0.3.0

## 0.2.2

### Patch Changes

- Updated dependencies [ba055c3]
- Updated dependencies [ba055c3]
  - @pdfbastion/core@0.2.2

## 0.2.1

### Patch Changes

- Updated dependencies [20e8318]
  - @pdfbastion/core@0.2.1

## 0.2.0

### Minor Changes

- a659cb9: Add `addFormField`: create text fields, checkboxes, radio groups, dropdowns, list boxes and empty
  signature fields, upright on rotated pages. A name already in the form fails with the new
  `FIELD_EXISTS` error code.
  
  `fillForm` now keeps the automatic font size of a field: filling it again with a longer text, here
  or in a PDF reader, fits the new text.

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

- 8b4de98: Add `formsPlugin`, which implements `fillForm` (text, checkbox, radio, dropdown and list fields,
  values checked against the field, appearances redrawn, XFA data removed with a warning),
  `flattenForm` and `signVisual` (image or typed signature in an area, optional date under it and
  initials on the other pages).
- 1d35f02: Create the package structure: ESM + CJS builds with bundled type declarations, Node 20+ and evergreen browsers.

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
