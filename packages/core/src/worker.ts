/**
 * Pool worker entry (Web Worker or Node `worker_threads`). Built as `dist/worker.js`; the pool
 * loads it with `new URL('./worker.js', import.meta.url)`.
 */
import { configure, resetConfig } from './config.ts';
import { deserializeError, type ToWorkerMessage, type WasmReply } from './runtime/protocol.ts';
import { execute } from './runtime/execute.ts';
import {
  resultBytes,
  serializeError,
  transferable,
  type RunMessage,
  type WorkerMessage,
} from './runtime/protocol.ts';

/** Answers to this worker's `wasm` requests, by asset. */
const wasmRequests = new Map<string, (reply: WasmReply) => void>();

interface Port {
  post(message: WorkerMessage, transfer?: ArrayBuffer[]): void;
  listen(handler: (message: ToWorkerMessage) => void): void;
}

interface NodePort {
  postMessage(message: unknown, transfer?: readonly ArrayBuffer[]): void;
  on(event: 'message', handler: (message: RunMessage) => void): void;
}

interface WorkerScope {
  postMessage(message: unknown, transfer?: ArrayBuffer[]): void;
  addEventListener(type: 'message', handler: (event: { data: ToWorkerMessage }) => void): void;
}

async function connect(): Promise<Port> {
  const proc = (globalThis as { process?: { versions?: { node?: string } } }).process;
  if (typeof proc?.versions?.node === 'string') {
    const specifier = 'node:worker_threads';
    const { parentPort } = (await import(
      /* webpackIgnore: true */ /* @vite-ignore */ specifier
    )) as {
      parentPort: NodePort | null;
    };
    if (!parentPort) throw new Error('The PDF Bastion worker must run in a worker thread.');
    return {
      post: (message, transfer = []) => {
        parentPort.postMessage(message, transfer);
      },
      listen: (handler) => {
        parentPort.on('message', handler);
      },
    };
  }
  const scope = globalThis as unknown as WorkerScope;
  return {
    post: (message, transfer = []) => {
      scope.postMessage(message, transfer);
    },
    listen: (handler) => {
      scope.addEventListener('message', (event) => {
        handler(event.data);
      });
    },
  };
}

/** Ask the calling thread to locate a WASM asset with its `wasm.resolve`. */
function requestWasm(port: Port, id: number, asset: string): Promise<string | Uint8Array> {
  return new Promise((resolve, reject) => {
    wasmRequests.set(asset, (reply) => {
      wasmRequests.delete(asset);
      if (reply.error) reject(deserializeError(reply.error));
      else if (reply.bytes) resolve(reply.bytes);
      else if (reply.url !== undefined) resolve(reply.url);
      else reject(new Error(`wasm.resolve gave nothing for ${asset}.`));
    });
    port.post({ type: 'wasm', id, asset });
  });
}

async function handle(port: Port, message: RunMessage): Promise<void> {
  const { id } = message;
  try {
    // The calling thread's settings for this job (it may have called configure() since).
    resetConfig();
    configure({
      workers: { enabled: false },
      limits: message.limits,
      wasm: {
        ...(message.wasm.baseUrl === undefined ? {} : { baseUrl: message.wasm.baseUrl }),
        ...(message.wasm.resolve
          ? { resolve: (asset: string) => requestWasm(port, id, asset) }
          : {}),
      },
    });
    const result = await execute(message.recipe, {
      inputs: message.inputs,
      names: message.names,
      secrets: message.secrets,
      ...(message.progress
        ? {
            onProgress: (progress) => {
              port.post({ type: 'progress', id, progress });
            },
          }
        : {}),
      ...(message.warnings
        ? {
            onWarning: (warning) => {
              port.post({ type: 'warning', id, warning });
            },
          }
        : {}),
    });
    port.post({ type: 'result', id, result }, transferable(resultBytes(result)));
  } catch (error) {
    port.post({ type: 'error', id, error: serializeError(error) });
  }
}

void connect().then((port) => {
  port.listen((message) => {
    if (message.type === 'run') void handle(port, message);
    else if (message.type === 'wasm') wasmRequests.get(message.asset)?.(message);
  });
  port.post({ type: 'ready' });
});
