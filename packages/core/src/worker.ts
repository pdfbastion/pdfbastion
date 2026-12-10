/**
 * Pool worker entry (Web Worker or Node `worker_threads`). Built as `dist/worker.js`; the pool
 * loads it with `new URL('./worker.js', import.meta.url)`. It knows core's operations only.
 */
import { serveWorker } from './runtime/serve-worker.ts';

serveWorker();
