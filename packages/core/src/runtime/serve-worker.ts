/**
 * The pool worker's side of the protocol (Web Worker or Node `worker_threads`), shared by core's
 * worker script and the `pdfbastion` package's.
 */
import { configure, resetConfig } from '../config.ts';
import type { DocumentSession } from './document-session.ts';
import { execute } from './execute.ts';
import {
  answerBytes,
  deserializeError,
  resultBytes,
  serializeError,
  transferable,
  type CallMessage,
  type OpenMessage,
  type RunMessage,
  type ToWorkerMessage,
  type WasmReply,
  type WorkerMessage,
} from './protocol.ts';

/** Answers to this worker's `wasm` requests, by asset. */
const wasmRequests = new Map<string, (reply: WasmReply) => void>();

/** A worker's link to the thread that started it. @internal */
export interface Port<In = ToWorkerMessage, Out = WorkerMessage> {
  post(message: Out, transfer?: ArrayBuffer[]): void;
  listen(handler: (message: In) => void): void;
}

interface NodePort {
  postMessage(message: unknown, transfer?: readonly ArrayBuffer[]): void;
  on(event: 'message', handler: (message: never) => void): void;
}

interface WorkerScope {
  postMessage(message: unknown, transfer?: ArrayBuffer[]): void;
  addEventListener(type: 'message', handler: (event: { data: never }) => void): void;
}

/** The link, in a Web Worker or a Node `worker_threads` one. @internal */
export async function connect<In = ToWorkerMessage, Out = WorkerMessage>(): Promise<Port<In, Out>> {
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

/** The calling thread's settings for this job (it may have called configure() since). */
function applySettings(port: Port, id: number, message: RunMessage | OpenMessage): void {
  resetConfig();
  configure({
    workers: { enabled: false },
    limits: message.limits,
    wasm: {
      ...(message.wasm.baseUrl === undefined ? {} : { baseUrl: message.wasm.baseUrl }),
      ...(message.wasm.resolve ? { resolve: (asset: string) => requestWasm(port, id, asset) } : {}),
    },
  });
}

/** The document this worker holds, once `open` succeeded (`openDocument()` workers only). */
let session: Promise<DocumentSession> | undefined;

async function openDocument(port: Port, message: OpenMessage): Promise<void> {
  const { id } = message;
  try {
    if (session) throw new Error('This worker already holds a document.');
    applySettings(port, id, message);
    const { DocumentSession } = await import('./document-session.ts');
    session = DocumentSession.open(message.bytes, message.password);
    const opened = await session;
    port.post({ type: 'opened', id, pageCount: opened.pageCount });
  } catch (error) {
    session = undefined;
    port.post({ type: 'error', id, error: serializeError(error) });
  }
}

async function call(port: Port, message: CallMessage): Promise<void> {
  const { id } = message;
  try {
    if (!session) throw new Error('No document is open in this worker.');
    const value = await (await session).call(message.request, () => undefined);
    port.post({ type: 'value', id, value }, transferable(answerBytes(value)));
  } catch (error) {
    port.post({ type: 'error', id, error: serializeError(error) });
  }
}

async function handle(port: Port, message: RunMessage): Promise<void> {
  const { id } = message;
  try {
    applySettings(port, id, message);
    const result = await execute(message.recipe, {
      inputs: message.inputs,
      moreImages: message.moreImages,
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

/**
 * Serves the pool's protocol in this worker: run recipes, hold an open document, relay WASM
 * requests. Operations are those registered in this worker: core's, and the plugins its script
 * registered with `use()` before calling this.
 *
 * @internal
 */
export function serveWorker(): void {
  void connect().then((port) => {
    port.listen((message) => {
      if (message.type === 'run') void handle(port, message);
      else if (message.type === 'open') void openDocument(port, message);
      else if (message.type === 'call') void call(port, message);
      else wasmRequests.get(message.asset)?.(message);
    });
    port.post({ type: 'ready' });
  });
}
