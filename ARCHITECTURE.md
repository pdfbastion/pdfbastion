# Architecture

How the library turns `pdf(file).rotate(…).save()` into bytes, and how the repository is laid out.
The public API is fixed by [ADR 0001](docs/adr/0001-public-api.md); this page explains what sits
behind it. Code paths are relative to `packages/core/src` unless stated otherwise.

## From a chain to a result

```mermaid
flowchart LR
  A["pdf(file)<br/>.rotate(…)<br/>.redact(…)"] -->|records steps| B[Pipeline<br/>immutable, lazy]
  B -->|"save() / toText() / …"| C[compile<br/>recipe/compile.ts]
  C --> D["JSON recipe<br/>+ files + secrets"]
  D --> E{workers<br/>available?}
  E -->|yes| F[Worker pool<br/>runtime/pool.ts]
  E -->|no| G[Calling thread]
  F --> H[Executor<br/>runtime/execute.ts]
  G --> H
  H --> I[Engines<br/>pdf-lib, PDFium, codecs]
  I --> J["Uint8Array / OutputFile[] /<br/>RenderedPage[] / text / info"]
```

1. **Pipeline** (`pipeline.ts`). Each fluent method returns a new pipeline with one more step,
   `{ op, args }`. Nothing is read until a terminal method runs (`save`, `saveAll`, `toImages`,
   `toText`, `extractImages`, `info`). Every method is declared in core, even when a plugin
   implements it, so editors autocomplete them all.
2. **Compile** (`recipe/compile.ts`). The live arguments (bytes, `Blob`s, passwords, `RegExp`s,
   dates) become a JSON recipe. Files turn into `{ "$input": id }` references and passwords into
   `{ "$secret": name }` references; their values travel next to the recipe, never inside it. A
   pipeline and its `toRecipe()` therefore always run the same code.
3. **Run** (`runtime/run.ts`). The recipe goes to a worker when every step can run there, and to
   the calling thread otherwise (workers disabled or unavailable).
4. **Execute** (`runtime/execute.ts`). The executor validates the recipe, applies the limits
   (`maxInputBytes`, `maxPages`, `timeoutMs`), opens the inputs, then runs each step on the engine
   its operation declares. Progress, warnings and abort are reported throughout.

## Operations, plugins and engines

```mermaid
flowchart TB
  subgraph core["@pdfbastion/core"]
    R[Registry<br/>runtime/registry.ts]
    CO[Core operations<br/>pages, content, structure, repair]
    S[Argument schemas<br/>operations/*-schemas.ts]
  end
  subgraph plugins[Plugins]
    FO["@pdfbastion/forms"]
    AN["@pdfbastion/annotate"]
    SE["@pdfbastion/secure"]
    OP["@pdfbastion/optimize"]
  end
  FO & AN & SE & OP -->|"use(plugin)"| R
  CO --> R
  R --> PL["pdf-lib adapter<br/>engines/pdf-lib"]
  R --> PF["PDFium adapter<br/>engines/pdfium"]
  PF --> W[(pdfium.wasm)]
  R --> IM["Image codecs<br/>engines/image"]
  IM --> W2[(JPEG, PNG, WebP wasm)]
```

- **Operations** are `OperationDefinition`s: a name, the engine they run on, a zod parser for their
  arguments and a lazy `load()` of their implementation. A plugin is a named list of operations,
  plus the engines they need. `use()` registers them; the `pdfbastion` package does it for every
  official plugin.
- **Two engines** share the work ([ADR 0002](docs/adr/0002-engine-roles.md),
  [engine notes](docs/engines.md)):
  - **pdf-lib** (`@cantoo/pdf-lib`, pure JavaScript): page operations, content, forms,
    annotations, encryption, sanitization, compression. It loads fast and needs no WebAssembly.
  - **PDFium** (`@embedpdf/pdfium`, WebAssembly): rendering, text, search, true redaction, repair
    and `openDocument`. Its 2 MB (gzip) file is loaded once per worker, only when a step needs it.
- **Switching engines.** When the next step runs on another engine, the executor saves the
  document with the current engine and opens the bytes with the next one. `protect()` must come
  after any step on another engine, otherwise the encryption would be lost in the hand-over: the
  executor refuses such a recipe.
- **Two-phase operations.** An operation may declare a `finish` phase on another engine. `redact`
  removes page content on PDFium, then cleans form fields, annotations, metadata, XMP and bookmarks
  on pdf-lib.
- **WebAssembly files** are located by `engines/wasm.ts`, in this order: `configure({ wasm: {
resolve } })`, the installed package in Node, `wasm.baseUrl`, then the bundler's
  `new URL(…, import.meta.url)`. These are the only addresses the library ever reads.

## Workers

```mermaid
sequenceDiagram
  participant App as Calling thread
  participant Pool as Worker pool
  participant W as Worker
  App->>Pool: run(recipe, files, secrets)
  Pool->>W: job (files transferred, not copied)
  W-->>App: wasm request (when wasm.resolve is set)
  App-->>W: URL or bytes
  W-->>App: progress, warnings
  W->>Pool: result bytes (transferred)
  Pool->>App: result
  Note over Pool,W: Abort terminates the worker,<br/>which frees all its memory
```

- One job per worker at a time. Engines stay loaded between jobs; idle workers are stopped
  (`workers.idleTimeoutMs`).
- Browsers use Web Workers, Node uses `worker_threads`. The worker script ships in the package
  (`dist/worker.js`); the `pdfbastion` package ships its own, with every plugin registered, so
  plugin operations run in workers too.
- `openDocument()` keeps one document open in its own worker (`runtime/document-session.ts`):
  PDFium renders pages and reads text, pdf-lib reads the form, annotations, attachments and
  bookmarks on first need.
- If workers cannot start, the run falls back to the calling thread with the same executor.

## Errors

Every failure is a `PdfBastionError` with a stable `code` (`errors.ts`). Errors cross the worker
boundary as plain data and are rebuilt on the other side; `isPdfBastionError(error, code)`
recognizes them wherever they come from.

## Monorepo

```mermaid
flowchart BT
  core["@pdfbastion/core"]
  forms["@pdfbastion/forms"] --> core
  annotate["@pdfbastion/annotate"] --> core
  secure["@pdfbastion/secure"] --> core
  optimize["@pdfbastion/optimize"] --> core
  compare["@pdfbastion/compare"] --> core
  ocr["@pdfbastion/ocr"] --> core
  heic["@pdfbastion/heic"] --> core
  tiff["@pdfbastion/tiff"] --> core
  all[pdfbastion] --> forms & annotate & secure & optimize & compare
  cli["@pdfbastion/cli"] --> forms & annotate & secure & optimize & compare & ocr
  docs[apps/docs] --> all
  examples[examples/*] -.->|pnpm pack tarballs| all
```

| Folder                | Contents                                                                                                        |
| --------------------- | --------------------------------------------------------------------------------------------------------------- |
| `packages/core`       | Pipeline, recipes, registry, executor, workers, engines, core operations                                        |
| `packages/forms`      | `addFormFields`, `fillForm`, `flattenForm`, `signVisual`                                                        |
| `packages/annotate`   | `addAnnotations`, `removeAnnotations`, `flattenAnnotations`                                                     |
| `packages/secure`     | `protect`, `unlock`, `redact` (with personal data detection), `sanitize`                                        |
| `packages/optimize`   | `compress`, `grayscale`                                                                                         |
| `packages/compare`    | `compare`, a function: it reads two documents and is not a plugin                                               |
| `packages/ocr`        | `ocr`: reads pages with Tesseract in its own workers, writes invisible text; not in `pdfbastion`                |
| `packages/heic`       | Turns HEIC photos into JPEG with libheif (LGPL-3.0) in its own workers; not in `pdfbastion`                     |
| `packages/tiff`       | Turns each page of a TIFF file into PNG or JPEG with `@imgalchemy/core` in its own workers; not in `pdfbastion` |
| `packages/pdfbastion` | Re-exports core and the plugins, registers them, ships a worker with all of them                                |
| `packages/cli`        | The `pdfbastion` command                                                                                        |
| `packages/test-utils` | Private: corpus generator and test helpers                                                                      |
| `apps/docs`           | Documentation site (Next.js, Fumadocs) and recipe playground                                                    |
| `examples`            | Vite, Next.js and Node apps, installed from `pnpm pack` tarballs in CI                                          |
| `spikes`              | Tests that prove each engine capability the design relies on                                                    |
| `test-corpus`         | Small PDFs generated by `pnpm corpus:generate`                                                                  |
| `tooling`             | Custom lint rules, example and benchmark scripts                                                                |

Builds use tsdown (ESM, CJS and types) and Turborepo; tests use Vitest (Node and real browsers)
and Playwright (docs end to end). The pdfbastion.com website lives in a separate repository and
uses the published `pdfbastion` package.

## Architecture decision records

| #                                     | Decision                  |
| ------------------------------------- | ------------------------- |
| [0001](docs/adr/0001-public-api.md)   | Public API of the library |
| [0002](docs/adr/0002-engine-roles.md) | Engine roles              |

New decisions follow the template in [docs/adr/README.md](docs/adr/README.md).
