/**
 * The `pdfbastion` pool worker: core's worker with the official plugins registered, so their
 * operations run in workers too. Built as `dist/worker.js`, started by `index.ts`.
 */
import { annotatePlugin } from '@pdfbastion/annotate';
import { use } from '@pdfbastion/core';
import { serveWorker } from '@pdfbastion/core/internal/worker';
import { formsPlugin } from '@pdfbastion/forms';
import { optimizePlugin } from '@pdfbastion/optimize';
import { securePlugin } from '@pdfbastion/secure';

use(formsPlugin, annotatePlugin, securePlugin, optimizePlugin);
serveWorker();
