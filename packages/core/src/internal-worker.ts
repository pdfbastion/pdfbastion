/**
 * `@pdfbastion/core/internal/worker`: what a package needs to ship its own pool worker, one that
 * also runs its plugins' operations (the `pdfbastion` package does). Not a public API: it changes
 * without notice; official packages are released together, at the same version.
 *
 * @packageDocumentation
 * @internal
 */
export { serveWorker } from './runtime/serve-worker.ts';
export { shutdownWorkerPool, useWorkerScript, workerPoolStats } from './runtime/run.ts';
export type { WorkerScript } from './runtime/pool.ts';
