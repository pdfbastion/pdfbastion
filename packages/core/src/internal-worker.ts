/**
 * `@pdfbastion/core/internal/worker`: what a package needs to ship its own pool worker, one that
 * also runs its plugins' operations (the `pdfbastion` package does). Not a public API: it changes
 * without notice; official packages are released together, at the same version.
 *
 * @packageDocumentation
 * @internal
 */
export { getConfig } from './config.ts';
export { wasmBytes } from './engines/wasm.ts';
export { convertFiles } from './runtime/convert-files.ts';
export type { ConvertFile, ConverterSource } from './runtime/convert-files.ts';
export { serveConverter } from './runtime/serve-converter.ts';
export { detectSpawner, READY_TIMEOUT_MS } from './runtime/pool.ts';
export type { WorkerHandle, WorkerScript } from './runtime/pool.ts';
export { deserializeError, serializeError, transferable } from './runtime/protocol.ts';
export type { SerializedError, WasmSettings } from './runtime/protocol.ts';
export {
  resolveWasm,
  shutdownWorkerPool,
  useWorkerScript,
  wasmSettings,
  workerPoolStats,
} from './runtime/run.ts';
export { connect, serveWorker } from './runtime/serve-worker.ts';
export type { Port } from './runtime/serve-worker.ts';
