# 0006. API review before 1.0.0

- Status: Accepted
- Date: 2026-12-13

## Context

From 1.0.0 on, renaming or removing anything public needs a new major version. This is a review of the whole public API of the nine packages, as published in 0.4.0: types, argument checks, errors, warnings, plugin contract and documentation. Behavior described below was tried on 0.4.0 installed from npm, except where a point says it was read in the source.

The base holds up and is not questioned: lazy and immutable pipelines, bytes in and bytes out, pages from 1, points from the top-left corner of the displayed page, typed errors with a `code`, recipes without files or passwords, one version for all packages.

All points below were accepted on 2026-12-13.

## A. Changes that break existing code

After 1.0.0, these would need a 2.0.0.

### A1. Four methods exist and always fail

`crop()`, `resize()`, `addLink()` and `grayscale()` are typed and autocompleted, and fail with `UNSUPPORTED_OPERATION`. For `grayscale()`, the message even asks to install a package that does not have it.

**Proposed:** write `crop`, `resize` and `addLink`, which are common needs, and remove `grayscale`. It can come back in a minor version.

### A2. One name for an area of a page

The same rectangle has four names:

| Today                                                                                  | Name            |
| -------------------------------------------------------------------------------------- | --------------- |
| `addFormField`, `addAnnotation`, `signVisual`, `addLink`                               | `area`, `areas` |
| `redact({ areas: [{ page, rect }] })`, fields and annotations read by `openDocument()` | `rect`          |
| `search()`, `findPersonalData()`, `toText({ withPositions: true })`                    | `boxes`, `box`  |
| `compare()`                                                                            | `regions`       |

**Proposed:** `area` and `areas` everywhere. What is read can then be given back without renaming, for example a search result to `redact()`.

### A3. Other names that differ for the same thing

| Today                                        | Proposed                          | Why                                                           |
| -------------------------------------------- | --------------------------------- | ------------------------------------------------------------- |
| `extract(pages)`                             | `extractPages(pages)`             | Next to `removePages` and `extractImages`, `extract` is vague |
| `pageNumbers({ startAt })`                   | `start`                           | As in `bates` and `setPageLabels`                             |
| `sanitize({ embeddedFiles })`                | `attachments`                     | The word used everywhere else                                 |
| `signVisual({ page: 1 \| 'all' \| 'last' })` | `pages`, the usual page selection | Every operation on several pages has `pages`                  |
| Error `FIELD_EXISTS`                         | `FORM_FIELD_EXISTS`               | As `FORM_FIELD_NOT_FOUND`                                     |
| Type `PiiDetector`                           | `PersonalDataType`                | As `findPersonalData` and `PersonalDataHit`                   |

### A4. Lists given as arrays

`addAnnotation(a, b)` and `addFormField(a, b)` take any number of arguments, so they can never get options. `setBookmarks`, `setPageLabels` and `merge` take an array.

**Proposed:** `addAnnotations([a, b])` and `addFormFields([a, b])`.

### A5. One way to read an open document

`doc.bookmarks()`, `doc.layers()` and `doc.pageLabels()`, but `doc.form.fields()`, `doc.annotations.list()` and `doc.attachments.list()`.

**Proposed:** `doc.formFields()`, `doc.formValues()`, `doc.annotations({ pages })`, `doc.attachments()`, `doc.attachment(name)`.

Their methods also accept `onProgress` and `onWarning`, which are never called (read in the source; tried on `render()` and `search()`). **Proposed:** accept `signal` alone, on all of them.

### A6. One direction of rotation

`rotate({ degrees: 90 })` turns pages clockwise. `rotate` in `addText` and `watermark` turns counter-clockwise.

**Proposed:** clockwise everywhere, as in CSS, whose coordinates also go down from the top-left corner. The default watermark keeps its look (45 becomes −45). This is the one change that gives a different result without an error: it needs a clear notice.

### A7. Error codes that say what went wrong

- `toImages({ dpi: -1 })` and `protect().toText()` fail with `INVALID_RECIPE`, although the caller wrote no recipe. **Proposed:** `INVALID_ARGUMENT`; `INVALID_RECIPE` only for a recipe that cannot be read.
- Saving an encrypted file without `unlock()` or `protect()` fails with `INVALID_ARGUMENT`, like a typing mistake. **Proposed:** a code of its own, `ENCRYPTION_CHOICE_REQUIRED`, so that an application can ask its user.

### A8. Unknown options of `save()`, `toImages()`… are refused

`save({ incremantal: true })` is accepted and the mistake ignored: here, the digital signatures would be lost. The operations (`rotate`, `redact`…) already refuse unknown options. TypeScript catches this, JavaScript does not.

**Proposed:** refuse them too, with `INVALID_ARGUMENT`.

### A9. Node.js 22 or later

The packages announce Node.js 20, which has had no security updates since April 2026. Our CI only runs Node.js 26, so neither 20 nor 22 is tested.

**Proposed:** announce 22 or later, and run the tests on 22 and on the current version.

### A10. The plugin contract stays outside the 1.0 promise

Writing a plugin means working with the document objects of pdf-lib or PDFium, which we do not control. The contract is marked `@beta`, "may change before 1.0". Nobody has written a third-party plugin that we know of, and the docs have no page about it.

**Proposed:** keep `use()` and the official plugins stable, and say that the rest of the contract may change in a minor version after 1.0 too. Remove the names that stand for nothing: engines `qpdf`, `image` and `js`, and `qpdf.wasm`.

### A11. Values of forms (added on 2026-12-16, for 1.0.0)

Found in the last review before the freeze. An empty dropdown is read `[]` and an answered one `'FR'`; a list box with a single choice reads a string, and one with several a list. The shape depends on what was chosen.

**Accepted:** the shape depends on the type of the field only: the option or `null` for a dropdown, as for radio buttons, and always a list for a list box. `fillForm()` also takes `null`, which clears a field of any type. This is the one break between 0.8.0 and 1.0.0.

## B. Improvements that break nothing

They could come after 1.0.0, but the first three matter to anyone who starts with the library.

- **B1. Error messages that name the option.** `rotate({ degrees: 90, page: 1 })` answers `Invalid arguments for "rotate": ✖ Invalid input`. It should say that `page` is unknown. A wrong value should come with the values allowed.
- **B2. A list of warnings.** `PdfBastionWarning.code` is a plain string. 16 of the 26 codes are in no guide, among them `TEXT_IN_IMAGES` and `ATTACHMENTS_NOT_REDACTED`, which matter for redaction. Proposed: `WARNING_CODES`, a `WarningCode` type, and a page in the docs.
- **B3. Say when JavaScript is removed.** `save()` removes it by default, without a warning. A form with calculated fields stops calculating. Proposed: a `JAVASCRIPT_REMOVED` warning. The default does not change.
- **B4. A clear message for mixed versions.** With `pdfbastion` and `@pdfbastion/ocr` at different versions, two copies of core are installed, and the error is about PDFium. `use()` can compare the versions and say what to install.
- **B5. Read an encrypted file after a step.** `pdf(file, { password }).rotate(…).toText()` asks for `unlock()`, although nothing is saved.
- **B6. `saveAll()` with the options of `save()`.** Recipes accept `deterministic`, `linearize` and `keepJavaScript` for split files; the method does not have them.
- **B7. Take a setting back.** `configure({ limits: { timeoutMs: undefined } })` is ignored: a timeout, once set, cannot be removed.
- **B8. `verifySignatures({ input, password })`,** as `compare()` and `exportXfdf()` accept.

## C. Documentation

1.0.0 asks for complete docs. Missing or wrong today:

- **Wrong:** the types of `sanitize()` say that every flag is on by default, and the security page says that it removes links. It keeps them, unless `links: true`. Proposed: correct the texts and keep the behavior, since links are a visible part of the document.
- **Wrong:** the FAQ has a broken sentence about `incremental`. The packages page leaves out `importXfdf` and `exportXfdf`. The types and the README of core mention a HEIC plugin that does not exist.
- **No guide** mentions these twelve working methods: `addImage`, `addShape`, `watermark`, `headerFooter`, `setMetadata`, `repair`, `addAttachment`, `removeAttachments`, `addAnnotation`, `removeAnnotations`, and `search` and `bookmarks` of open documents. They are only in the generated API pages.
- **No page** for errors, for warnings, or for moving from 0.x to 1.0.

## Looked at, and better left alone

- `duplicate`, `insertBlank`, `reorder`: short, and clear enough in context.
- Values such as `'freeText'` and `'lowerRoman'` next to `'credit-card'` and `'aes-256'`: two styles, but fixing them would change many stored recipes for little.
- `compare()` results named `a` and `b`, like its arguments.
- A single language for `ocr()`: a list can be accepted later without breaking anything.
- Recipes always made for a PDF by `toRecipe()`: other outputs can be added later.

## Stored recipes

The docs promise that old recipes keep running. The renamed operations and options are part of recipes, so the new format becomes version 2, and `runRecipe()` converts version 1 when it reads it, the direction of rotation included. This conversion needs tests for each renamed name.

## Plan

1. **0.5.0:** the accepted points of A, B1 to B4, the conversion of old recipes, and a page that lists each change with the code before and after. The command line keeps its commands and options. pdfbastion.com moves to 0.5.0 in the same step.
2. **0.6.0:** the rest of B, and the missing guides.
3. **1.0.0:** when two minor versions in a row have broken nothing, which is the rule of the project. 0.5.0 restarts that count, so 1.0.0 comes after 0.6.0 and 0.7.0 at the earliest.

Old names are not kept as aliases: the library has been public for two days, and before 1.0 a minor version may break.
