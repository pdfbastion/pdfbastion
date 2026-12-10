# 0001. Public API of the library

- Status: **Accepted** (2026-12-07, all decisions and the five answers below approved)
- Date: 2026-12-07
- Issue: #3

## Context

The spec (§5) sketches the API: a fluent pipeline `pdf(input).merge(…).save()`, terminal methods, a low-level document API, JSON recipes, typed errors, `configure()` and plugins registered with `use()`. Once `0.1.0` is on npm, changing these names is a breaking change, so they are fixed here, before any implementation.

The types-only skeleton lives in `packages/core/src/api/` and is exported from `@pdfbastion/core`; `api.test-d.ts` shows the intended usage and is checked by `pnpm typecheck`. Only `PdfBastionError` and `isPdfBastionError` exist at run time so far.

## Decisions

### 1. Entry points

| Function                                                | Returns                 | Notes                                   |
| ------------------------------------------------------- | ----------------------- | --------------------------------------- |
| `pdf(input, { password?, id? })`                        | `PdfPipeline`           | Start from a PDF                        |
| `fromImages(images, options?)`                          | `PdfPipeline`           | Start from images, one page each        |
| `openDocument(input, { password? })`                    | `Promise<PdfDocument>`  | Inspection, viewers                     |
| `runRecipe(recipe, { inputs, secrets?, …run options })` | `Promise<RecipeResult>` | Execute a stored recipe                 |
| `configure(config)`                                     | `void`                  | Global defaults                         |
| `use(...plugins)`                                       | `void`                  | Register plugins (done by `pdfbastion`) |

`fromImages` is a top-level function rather than a pipeline method: a pipeline always has one current document, and `fromImages` creates it.

### 2. Inputs: bytes or a Node path, never a URL

`PdfInput = Uint8Array | ArrayBuffer | Blob | ReadableStream<Uint8Array> | string`, where a string is a **file system path, Node only**.

**Change from the spec:** §5.1 lists "URL string" as an input. Fetching a URL is a network request, which §4.1 forbids and the lint rule blocks. Callers fetch the bytes themselves. The only exception is the user-provided WASM location (decision 9).

### 3. Pipelines are immutable, lazy and not thenable

- Every operation returns a **new** pipeline holding one more step; nothing is read before a terminal method. A pipeline can be reused or branched (`const base = pdf(a).removePages([1]); base.save(); base.rotate(…).save()`), which a mutable builder would silently break. Recording a step costs one small array copy.
- A pipeline has no `then`, so `await pdf(a)` does not start anything; for projects using typescript-eslint, `await-thenable` flags it.
- `split()` returns a `SplitPipeline` whose only terminal is `saveAll()`: the type system prevents `split(…).save()` (spec: `save()` single PDF, `saveAll()` several).

### 4. Terminal methods

`save()` → `Uint8Array` · `saveAll()` → `OutputFile[]` (`{ name, bytes, mimeType }`) · `toImages()` → `RenderedPage[]` · `toText()` → `string`, or `TextRun[]` with `{ withPositions: true }` (overload) · `extractImages()` → `OutputFile[]` · `info()` → `DocumentInfo`.

All return **bytes, never `Blob`**: identical in browsers and Node, transferable from workers, and `new Blob([bytes])` is one line in the app.

Every terminal accepts `RunOptions`: `signal` (abort → `ABORTED`), `onProgress({ percent, step, stepCount, stage, op })`, and **`onWarning`** (new). Some operations succeed partially and must say so without failing, the main case being redaction: text inside images cannot be removed without OCR (§14). `save()` also takes `incremental` (keeps signatures), `deterministic` (fixed ID, no generated dates; §4.9) and `keepJavaScript` (default `false`; §4.10).

### 5. Pages and coordinates

- Pages are **1-based**; negative numbers count from the end (`-1` = last page).
- `PageSelection` = `'all' | 'odd' | 'even' | 'first' | 'last' | (number | { from, to? })[] | '1-3, 5, 8-last'`. The string form is what CLI and website users type.
- A page number refers to the document **at that step**, after the previous operations.
- **Coordinates:** points (1/72 in), **origin at the top-left of the page as displayed** (rotation and crop box applied), y downward. That is the frame of a thumbnail a user clicks on, so the website can pass clicks through unchanged. PDF user space (bottom-left, unrotated) stays an adapter concern.
  **Change from the spec example:** `signVisual({ x: 400, y: 80 })` was bottom-left. Areas are now explicit rectangles: `area: { x, y, width, height }`.
- Colors are hex strings (`'#rrggbb'`, `'#rrggbbaa'`).

### 6. Operation names

`merge, split, extract, removePages, reorder, rotate, duplicate, insertBlank, crop, resize, setMetadata, repair, addText, addImage, addShape, watermark, pageNumbers, headerFooter, addLink, setBookmarks, addAttachment, removeAttachments, addAnnotation, removeAnnotations, flattenAnnotations, fillForm, flattenForm, signVisual, protect, unlock, redact, sanitize, compress, grayscale` (milestones M1–M3). The method name is the recipe `op` name. Arguments are in `api/operations.ts`.

Renamed from spec §6 wording: `metadata set` → **`setMetadata`**, `bookmarks create` → **`setBookmarks`**, annotation "create" → **`addAnnotation`**. Read-side features (metadata, bookmarks, annotations, form fields, attachments, search) live on `PdfDocument` or `info()`, not in the pipeline.

### 7. Plugins: core declares every operation, plugins implement them

All fluent methods are typed in core, so `pdf(a).redact(…)` autocompletes even when only `@pdfbastion/core` is installed. Recording a step is generic (`{ op, args }`), so this adds no runtime weight to the core entry, only declarations. The plugin that implements an operation validates its args (zod) and runs it; without that plugin the run fails with `UNSUPPORTED_OPERATION` and a message naming the package to install.

Alternative rejected: plugins adding methods through module augmentation. Types would appear as soon as the package is imported, even without `use()`, so it gives no extra safety, and it needs prototype patching at run time.

Third-party operations: extend `OperationArgs` through declaration merging and call `pipeline.op(name, args)`. The plugin _authoring_ contract (how an operation runs on an engine) depends on the engine adapters and is defined in step 4. `PdfBastionPlugin` is `@beta` until then.

**Added in step 13:** an `OperationDefinition` may carry `finish: { engine, load }`, a second phase that runs right after the first, on another engine, with the same arguments. `redact` uses it: page content is redacted on PDFium, then form fields, annotations, metadata, XMP and bookmarks on pdf-lib, which PDFium cannot edit. The executor switches engines between the phases as it does between steps. Operations with several outputs (split) cannot have one.

### 8. Recipes never contain bytes or passwords

```json
{
  "version": 1,
  "inputs": [
    { "id": "contract", "kind": "pdf" },
    { "id": "annex", "kind": "pdf" }
  ],
  "steps": [
    { "op": "merge", "args": { "inputs": [{ "$input": "annex" }] } },
    { "op": "protect", "args": { "userPassword": { "$secret": "userPassword" } } }
  ],
  "output": { "kind": "pdf" }
}
```

- Files are `{ "$input": id }` references. Ids come from `pdf(x, { id })` / `{ input, id }`, else `input-1`, `input-2`… in order of appearance. Images, fonts and attachments are inputs too (`kind`).
- **Passwords are `{ "$secret": name }` references**, given at run time: `runRecipe(recipe, { inputs, secrets })`. **Change from the spec:** §5.4 had `inputs[].password` in the recipe. A recipe is meant to be logged, shared in a playground URL or sent to a future server, so it must not leak passwords. `toRecipe({ includeSecrets: true })` keeps them inline, for in-process use only.
- `RegExp` (redaction patterns) are serialized as `{ source, flags }`.
- `output.kind`: `pdf | pdfs | images | text | imageFiles | info` (`imageFiles` is `extractImages()`, added in step 12). `runRecipe` returns a `RecipeResult` union discriminated by `kind`.
- Validation errors → `INVALID_RECIPE`; unknown op → `UNSUPPORTED_OPERATION`. `version` only changes on incompatible format changes, and old versions keep running.

### 9. Configuration

`configure({ workers: { enabled, max, idleTimeoutMs }, wasm: { baseUrl, resolve }, limits: { maxPages, maxInputBytes, timeoutMs } })`. It merges into global defaults. `wasm.resolve(asset)` returns a URL or bytes, for bundlers that import WASM as URLs; Node resolves assets from the package and ignores `wasm`. Loading WASM from that URL is the only place the library touches a URL. It sits in one module, behind an explicit lint exception.

### 10. Errors

`PdfBastionError` with `code` (string union `ErrorCode`, list exported as `ERROR_CODES`), `message` (English, for developers), `details` (machine context, never file content) and `cause`. Use `isPdfBastionError(error, code?)` rather than `instanceof`: it also recognizes errors coming back from a worker or from a second copy of the package. **Added to the spec's list:** `INVALID_ARGUMENT` (bad options) and `INVALID_RECIPE` (bad recipe), so that `INVALID_INPUT` keeps meaning "this file is not a usable PDF/image". Adding a code is a minor change; renaming or removing one is breaking.

### 11. Low-level document API

`openDocument()` → `PdfDocument`: `pageCount`, `info()`, `getPage(n)` → `PdfPage` (`width`, `height`, `rotation`, `render()`, `text()`), `search(query | RegExp)`, `findPersonalData(detectors)` (added in step 14), `form.fields()` / `form.values()`, `annotations.list(page?)`, `attachments.list()` / `get(name)`, `bookmarks()`, `close()`. It implements `AsyncDisposable`, so `await using doc = await openDocument(file)` closes it automatically. Everything is async because the document may live in a worker.

## Consequences

- The skeleton fixes names now; implementations from step 4 on must match `api/*.ts`, and any change to them goes through an ADR or a PR flagged "Public API".
- Core's type declarations are about 34 kB (9.9 kB gzipped, types only). The JavaScript entry stays tiny; the 30 KB budget in §8.2 is unaffected.
- Spec §5 updated to v1.3 on acceptance: URL inputs removed, secrets as references, top-left coordinates, the two new error codes, the renamed operations, `onWarning`.

## Questions for approval (answered 2026-12-07: all recommendations accepted)

1. **Coordinates top-left, as displayed** (decision 5), instead of PDF's native bottom-left. Recommended.
2. **No URL inputs** (decision 2). Recommended.
3. **Passwords as `$secret` references** in recipes (decision 8). Recommended.
4. **Global `configure()` only.** An instance API (`createBastion(config)` returning its own `pdf`, `use`, …) would allow two configurations in one process (tests, SSR, a server with per-tenant limits). It can be added later without breaking anything, so it is not proposed for 0.1.
5. **The name `pdf`** for the entry function clashes with the common variable name `const pdf = …`. Alternatives: `bastion(input)`, `pdfPipeline(input)`. Recommended: keep `pdf` (short, it reads well, and named imports can be aliased).
