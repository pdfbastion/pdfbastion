/**
 * The worker of `@pdfbastion/heic` (Web Worker or Node `worker_threads`): converts the photos it is
 * given. Built as `dist/worker.js`, started by `convert.ts`.
 */
import { serveConverter } from '@pdfbastion/core/internal/worker';

import { convertPhoto } from './photo.ts';

serveConverter(async (bytes) => [await convertPhoto(bytes)]);
