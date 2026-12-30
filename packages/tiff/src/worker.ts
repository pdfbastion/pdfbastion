/**
 * The worker of `@pdfbastion/tiff` (Web Worker or Node `worker_threads`): reads the files it is
 * given. Built as `dist/worker.js`, started by `convert.ts`.
 */
import { serveConverter } from '@pdfbastion/core/internal/worker';

import { convertPages } from './pages.ts';

serveConverter(convertPages);
