/**
 * Pool worker entry (Web Worker or Node `worker_threads`). Built as `dist/worker.js`; the pool
 * loads it with `new URL('./worker.js', import.meta.url)`.
 */
import { configure } from './config.ts';
import { execute } from './runtime/execute.ts';
import {
  resultBytes,
  serializeError,
  transferable,
  type RunMessage,
  type WorkerMessage,
} from './runtime/protocol.ts';

interface Port {
  post(message: WorkerMessage, transfer?: ArrayBuffer[]): void;
  listen(handler: (message: RunMessage) => void): void;
}

interface NodePort {
  postMessage(message: unknown, transfer?: readonly ArrayBuffer[]): void;
  on(event: 'message', handler: (message: RunMessage) => void): void;
}

interface WorkerScope {
  postMessage(message: unknown, transfer?: ArrayBuffer[]): void;
  addEventListener(type: 'message', handler: (event: { data: RunMessage }) => void): void;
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

async function handle(port: Port, message: RunMessage): Promise<void> {
  const { id } = message;
  try {
    configure({ workers: { enabled: false }, limits: message.limits });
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
  });
  port.post({ type: 'ready' });
});
