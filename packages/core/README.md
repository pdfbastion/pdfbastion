# @pdfbastion/core

Core of PDF Bastion: the pipeline, recipes, plugin registry, errors and the page operations.
Everything runs locally: the library never makes a network request.

> Work in progress: not published yet. See the [PDF Bastion repository](https://github.com/pdfbastion/pdfbastion).

## Pipeline

A pipeline is immutable and lazy. Each operation returns a new pipeline; nothing is read until a
terminal method (`save`, `saveAll`, `info`) runs.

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
(`ranges`, `every`, `maxBytes`, `byBookmarks`), `extract`, `removePages`, `reorder`, `rotate`,
`duplicate`, `insertBlank`, `setMetadata`. Other operations are declared and typed here and
provided by plugins (`@pdfbastion/forms`, `annotate`, `secure`, `optimize`); without the plugin
they fail with `UNSUPPORTED_OPERATION`, naming the package to install.

### Saving

- JavaScript is removed unless `save({ keepJavaScript: true })`.
- `save({ deterministic: true })` gives byte-identical output for identical input and steps.
- `save({ incremental: true })` appends the changes to the original bytes, which keeps existing
  digital signatures valid.
- An encrypted input is never saved without its encryption by accident: the pipeline needs
  `unlock()` or `protect()` (from `@pdfbastion/secure`).

### Progress, warnings, abort

```ts
await pdf(file)
  .extract('1-3')
  .save({
    signal: controller.signal,
    onProgress: ({ percent, stage }) => {},
    onWarning: ({ code, message }) => {},
  });
```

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
  reported), and when a step comes from a plugin registered with `use()`, since plugins live on the
  thread that registered them.

The worker script is `dist/worker.js`, loaded with
`new Worker(new URL('./worker.js', import.meta.url), { type: 'module' })`, a pattern Vite,
webpack and Rollup recognize.

## Recipes

`toRecipe()` turns a pipeline into JSON without file bytes or passwords: inputs are referenced
by id (`{ "$input": "input-2" }`), passwords by name (`{ "$secret": "input-1.password" }`).
`runRecipe` runs it, with the same result as the pipeline it came from.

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

## Errors

Every failure is a `PdfBastionError` with a stable `code` (`INVALID_ARGUMENT`,
`PASSWORD_REQUIRED`, `WRONG_PASSWORD`, `PAGE_OUT_OF_RANGE`, `LIMIT_EXCEEDED`, `ABORTED`…). Use
`isPdfBastionError(error, code)` to test it.

## Plugins

`use(plugin)` registers a plugin. The plugin authoring types (`PdfBastionPlugin`,
`OperationDefinition`, `EngineAdapter`…) are `@beta` and may change before 1.0.

## License

MIT. Dependencies: [`@cantoo/pdf-lib`](https://github.com/cantoo-scribe/pdf-lib) (MIT),
[`zod`](https://zod.dev) (MIT).
