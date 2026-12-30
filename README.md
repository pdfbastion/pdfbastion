<p align="center">
  <img src="docs/logo.svg" alt="" width="72" height="72">
</p>

<h1 align="center">PDF Bastion</h1>

<p align="center"><strong>Your PDFs never leave your fortress.</strong></p>

<p align="center">
  The privacy-first PDF toolkit: merge, compress, sign, redact and sanitize PDFs locally, in the
  browser or Node, without ever uploading a file.
</p>

<p align="center">
  <a href="https://github.com/pdfbastion/pdfbastion/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/pdfbastion/pdfbastion/actions/workflows/ci.yml/badge.svg?branch=develop"></a>
  <a href="https://www.npmjs.com/package/pdfbastion"><img alt="npm version" src="https://img.shields.io/npm/v/pdfbastion"></a>
  <a href="https://www.npmjs.com/package/pdfbastion"><img alt="npm downloads" src="https://img.shields.io/npm/dm/pdfbastion"></a>
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-blue"></a>
  <a href="https://bundlephobia.com/package/@pdfbastion/core"><img alt="Bundle size" src="https://img.shields.io/bundlephobia/minzip/@pdfbastion/core"></a>
</p>

> The tools are on [pdfbastion.com](https://pdfbastion.com), the library on npm, and its docs on
> [docs.pdfbastion.com](https://docs.pdfbastion.com). Its API is stable:
> [what a new version may change](https://docs.pdfbastion.com/docs/concepts/versions).

## For users

**[pdfbastion.com](https://pdfbastion.com)** offers free PDF tools that run entirely in your
browser. No account, no ads, no watermark, no daily limit, and your files are never sent anywhere:
you can check it in your browser's network panel.

| Category      | Tools                                                                                                                                                                                                                                                                                                                                                           |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Organize      | [Merge](https://pdfbastion.com/merge-pdf), [Split](https://pdfbastion.com/split-pdf), [Organize](https://pdfbastion.com/organize-pdf), [Rotate](https://pdfbastion.com/rotate-pdf), [Delete pages](https://pdfbastion.com/delete-pdf-pages), [Extract pages](https://pdfbastion.com/extract-pdf-pages)                                                          |
| Convert       | [PDF to JPG](https://pdfbastion.com/pdf-to-jpg), [PDF to PNG](https://pdfbastion.com/pdf-to-png), [JPG to PDF](https://pdfbastion.com/jpg-to-pdf), [PNG to PDF](https://pdfbastion.com/png-to-pdf), [Images to PDF](https://pdfbastion.com/images-to-pdf), [HEIC to PDF](https://pdfbastion.com/heic-to-pdf), [PDF to text](https://pdfbastion.com/pdf-to-text) |
| Edit and sign | [Sign](https://pdfbastion.com/sign-pdf), [Fill a form](https://pdfbastion.com/fill-pdf-form), [Edit](https://pdfbastion.com/edit-pdf), [Watermark](https://pdfbastion.com/watermark-pdf), [Page numbers](https://pdfbastion.com/add-page-numbers)                                                                                                               |
| Security      | [Protect](https://pdfbastion.com/protect-pdf), [Unlock](https://pdfbastion.com/unlock-pdf), [Redact](https://pdfbastion.com/redact-pdf), [Remove metadata](https://pdfbastion.com/remove-pdf-metadata)                                                                                                                                                          |
| Optimize      | [Compress](https://pdfbastion.com/compress-pdf), [Repair](https://pdfbastion.com/repair-pdf)                                                                                                                                                                                                                                                                    |

The site is available in English, French, Spanish, German, Portuguese and Arabic. The
[user guide](docs/USER_GUIDE.md) explains each tool, its limits and what to do when something goes
wrong ([français](docs/fr/USER_GUIDE.md), [español](docs/es/USER_GUIDE.md),
[Deutsch](docs/de/USER_GUIDE.md), [português](docs/pt/USER_GUIDE.md),
[العربية](docs/ar/USER_GUIDE.md)).

## For developers

```bash
npm install pdfbastion
```

```ts
import { pdf } from 'pdfbastion';

// In a browser, `file` comes from an <input type="file">; in Node, it can be a path.
const bytes = await pdf(file)
  .removePages([2])
  .redact({ detect: ['email', 'iban'] })
  .compress()
  .protect({ userPassword: 'secret' })
  .save();
```

Every chain is recorded as a JSON **recipe** and runs in a **worker**, so the page never freezes.
The library makes **no network request**, ever: not even to load its WebAssembly.

### Features

| Area               | Operations                                                                                                                                               | Package                                    |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| Pages              | `merge`, `split`, `extractPages`, `removePages`, `removeBlankPages`, `reorder`, `rotate`, `crop`, `resize`, `duplicate`, `insertBlank`, `nUp`, `booklet` | `@pdfbastion/core`                         |
| Content            | `addText`, `addImage`, `addShape`, `addLink`, `watermark`, `pageNumbers`, `bates`, `headerFooter`, `setMetadata`                                         | `@pdfbastion/core`                         |
| Structure          | `setBookmarks`, `setLayers`, `setPageLabels`, `addAttachment`, `removeAttachments`, linearized files, incremental save that keeps signatures             | `@pdfbastion/core`                         |
| Convert            | `fromImages`, `fromText`, `fromMarkdown`, `fromSVG`, `toImages` (PNG, JPEG, WebP), `toText`, `toMarkdown`, `toTables`, `extractImages`                   | `@pdfbastion/core`                         |
| Read               | `openDocument`: pages, render, text, search, form fields, annotations, attachments, bookmarks, layers, page labels                                       | `@pdfbastion/core`                         |
| Forms & signatures | `addFormFields`, `fillForm`, `flattenForm`, `signVisual`                                                                                                 | `@pdfbastion/forms`                        |
| Annotations        | `addAnnotations`, `removeAnnotations`, `flattenAnnotations`, `importXfdf`, `exportXfdf`                                                                  | `@pdfbastion/annotate`                     |
| Security & privacy | `protect` (AES-256), `unlock`, `redact` (true removal, personal data detection), `sanitize`, `addSignature` (PAdES, with timestamps), `verifySignatures` | `@pdfbastion/secure`                       |
| Accessibility      | `checkAccessibility`: missing title, language, tags, texts of pictures, headers of tables, descriptions of fields                                        | `@pdfbastion/core`                         |
| Compare            | `compare`: changed areas and words, added and removed pages, a picture of the differences                                                                | `@pdfbastion/compare`                      |
| Text recognition   | `ocr`: makes scanned pages searchable, in a package of its own that `pdfbastion` does not include                                                        | `@pdfbastion/ocr`                          |
| HEIC photos        | Photos of iPhones wherever an image is accepted, in a package of its own that `pdfbastion` does not include                                              | `@pdfbastion/heic`                         |
| TIFF scans         | Each page of a TIFF file as a page, in a package of its own that `pdfbastion` does not include                                                           | `@pdfbastion/tiff`                         |
| Size & repair      | `compress`, `grayscale`, `repair`                                                                                                                        | `@pdfbastion/optimize`, `@pdfbastion/core` |

Every operation reports progress, can be cancelled with an `AbortSignal` and fails with a typed
error code.

### Where it runs

Current versions of Chrome, Edge, Firefox and Safari, and Node.js 22 or later. Bundlers that
understand `new Worker(new URL(…, import.meta.url))` work without plugins: Vite, webpack, Rollup,
Turbopack. Getting started guides: [browser](https://docs.pdfbastion.com/docs/getting-started/browser),
[Vite](https://docs.pdfbastion.com/docs/getting-started/vite),
[Next.js](https://docs.pdfbastion.com/docs/getting-started/nextjs),
[Node.js](https://docs.pdfbastion.com/docs/getting-started/node).

### Packages

| Package                                     | What it is                                                                                 |
| ------------------------------------------- | ------------------------------------------------------------------------------------------ |
| [`pdfbastion`](packages/pdfbastion)         | Everything but OCR, HEIC and TIFF in one install: core and the plugins, registered for you |
| [`@pdfbastion/core`](packages/core)         | Pipeline, recipes, workers, page and content operations, rendering, text                   |
| [`@pdfbastion/forms`](packages/forms)       | Fill and flatten forms, visual signatures                                                  |
| [`@pdfbastion/annotate`](packages/annotate) | Add, remove, flatten and exchange (XFDF) annotations                                       |
| [`@pdfbastion/secure`](packages/secure)     | Passwords, true redaction, personal data detection, sanitization, signature checks         |
| [`@pdfbastion/optimize`](packages/optimize) | Compression                                                                                |
| [`@pdfbastion/compare`](packages/compare)   | Compare two PDFs                                                                           |
| [`@pdfbastion/ocr`](packages/ocr)           | Make scans searchable (OCR); to add to `pdfbastion`                                        |
| [`@pdfbastion/heic`](packages/heic)         | Read HEIC photos; to add to `pdfbastion` (its decoder is LGPL-3.0)                         |
| [`@pdfbastion/tiff`](packages/tiff)         | Read TIFF scans, one page for each of theirs; to add to `pdfbastion`                       |
| [`@pdfbastion/cli`](packages/cli)           | The `pdfbastion` command                                                                   |

### Command line

```bash
npx @pdfbastion/cli merge a.pdf b.pdf -o merged.pdf
npx @pdfbastion/cli ocr scan.pdf --language fra.traineddata -o searchable.pdf
npx @pdfbastion/cli redact contract.pdf --detect email,iban -o clean.pdf
```

### Documentation

**[docs.pdfbastion.com](https://docs.pdfbastion.com)**: getting started, concepts, guides, the
API reference and a playground that runs recipes in your browser. The design is explained in
[ARCHITECTURE.md](ARCHITECTURE.md), and the security model in [SECURITY.md](SECURITY.md).

## Working on this repository

You need [Node.js 26](https://nodejs.org) (the version is in `.nvmrc`) and pnpm, which Corepack
installs at the version pinned in `package.json`. Allow about 10 minutes for the first run.

```bash
git clone https://github.com/pdfbastion/pdfbastion.git
cd pdfbastion
corepack enable
pnpm install
pnpm exec playwright install chromium firefox webkit   # headless browsers for the tests
pnpm ocr:languages                                     # language files for the OCR tests
pnpm build                                             # every package and app, cached by Turborepo
pnpm test                                              # unit, engine and browser tests
```

| Command                  | What it does                                                              |
| ------------------------ | ------------------------------------------------------------------------- |
| `pnpm build`             | Builds the packages (ESM, CJS and types) and the docs site                |
| `pnpm test`              | Vitest: unit tests in Node, browser tests in Chromium, Firefox and WebKit |
| `pnpm typecheck`         | TypeScript, every workspace                                               |
| `pnpm lint`              | ESLint, including the rule that forbids network APIs in `packages/*`      |
| `pnpm format`            | Prettier                                                                  |
| `pnpm size`              | Bundle size budgets (after `pnpm build`)                                  |
| `pnpm examples:check`    | The Vite, Next.js and Node examples, installed from `pnpm pack` tarballs  |
| `pnpm packages:check`    | publint and Are the Types Wrong? on the packed packages                   |
| `pnpm corpus:generate`   | Regenerates the test PDFs in `test-corpus/`                               |
| `pnpm changeset`         | Describes a change to a published package                                 |
| `pnpm --filter docs dev` | The docs site on http://localhost:3001                                    |

The docs site has its own README: [apps/docs](apps/docs/README.md). The pdfbastion.com website
lives in a separate repository. To contribute, read [CONTRIBUTING.md](CONTRIBUTING.md) and the
[code of conduct](CODE_OF_CONDUCT.md).

### Repository map

```text
packages/       published library packages (MIT)
apps/docs/      docs.pdfbastion.com: documentation and playground
examples/       Vite, Next.js and Node projects using the packages
spikes/         tests that prove what each PDF engine can do
test-corpus/    small PDFs used by the tests, generated by our own code
tooling/        lint rules, example and benchmark scripts
docs/           architecture decisions (ADR), user guides, engine notes
```

## License

The library packages (`packages/*`) are [MIT](LICENSE). Third-party code and its licenses are
listed in [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md).

## Credits

PDF Bastion stands on the work of others:
[PDFium](https://pdfium.googlesource.com/pdfium/) (Google and the PDFium authors), compiled to
WebAssembly by [EmbedPDF](https://github.com/embedpdf/embed-pdf-viewer);
[pdf-lib](https://github.com/Hopding/pdf-lib) by Andrew Dillon, through the maintained
[Cantoo fork](https://github.com/cantoo-scribe/pdf-lib);
[jSquash](https://github.com/jamsinclair/jSquash) image codecs, from the
[Squoosh](https://github.com/GoogleChromeLabs/squoosh) app;
[Tesseract](https://github.com/tesseract-ocr/tesseract), compiled to WebAssembly by
[tesseract-wasm](https://github.com/robertknight/tesseract-wasm);
[libheif](https://github.com/strukturag/libheif), through
[libheif-js](https://github.com/catdad-experiments/libheif-js); and
[qpdf](https://github.com/qpdf/qpdf) by Jay Berkenbilt, which our engine tests use to check the
files we write.
