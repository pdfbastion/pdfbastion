/**
 * PDF Bastion, all-in-one entry: re-exports `@pdfbastion/core` and the forms, annotate, secure
 * and optimize plugins and `compare()`, and registers the plugins, so every operation works without
 * `use()`.
 * Its own pool worker registers them too, so their operations run in workers like core's.
 *
 * @packageDocumentation
 */
import { annotatePlugin } from '@pdfbastion/annotate';
import { use } from '@pdfbastion/core';
import { useWorkerScript } from '@pdfbastion/core/internal/worker';
import { formsPlugin } from '@pdfbastion/forms';
import { optimizePlugin } from '@pdfbastion/optimize';
import { securePlugin } from '@pdfbastion/secure';

export * from '@pdfbastion/core';
export * from '@pdfbastion/forms';
export * from '@pdfbastion/annotate';
export * from '@pdfbastion/secure';
export * from '@pdfbastion/optimize';
export * from '@pdfbastion/compare';

const plugins = [formsPlugin, annotatePlugin, securePlugin, optimizePlugin];

use(...plugins);
useWorkerScript({
  plugins,
  // Literal `new Worker(new URL(…, import.meta.url))` so bundlers (Vite, webpack, Rollup) detect
  // and emit the worker file.
  browser: () => new Worker(new URL('./worker.js', import.meta.url), { type: 'module' }),
  // Built: dist/worker.js next to this file. From source (tests; Node strips types): worker.ts.
  // Kept out of bundlers' sight, like core's own Node worker URL (see its runtime/pool.ts).
  node: () =>
    new globalThis.URL(
      import.meta.url.endsWith('.ts') ? './worker.ts' : './worker.js',
      import.meta.url,
    ),
});
