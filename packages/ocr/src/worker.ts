/**
 * The worker of `@pdfbastion/ocr` (Web Worker or Node `worker_threads`): holds one document and
 * reads the pages it is asked for. Built as `dist/worker.js`, started by `read-pages.ts`.
 */
import { configure } from '@pdfbastion/core';
import {
  connect,
  deserializeError,
  type Port,
  serializeError,
} from '@pdfbastion/core/internal/worker';

import { PageReader } from './page-reader.ts';
import type { FromReader, ToReader } from './protocol.ts';

/** This worker's link to the thread that started it. */
type Link = Port<ToReader, FromReader>;

const wasmRequests = new Map<string, (reply: ToReader & { type: 'wasm' }) => void>();
let reader: PageReader | undefined;

/** Ask the calling thread to locate a WASM file with its `wasm.resolve`. */
function requestWasm(port: Link, asset: string): Promise<string | Uint8Array> {
  return new Promise((resolve, reject) => {
    wasmRequests.set(asset, (reply) => {
      wasmRequests.delete(asset);
      if (reply.error) reject(deserializeError(reply.error));
      else if (reply.bytes) resolve(reply.bytes);
      else if (reply.url !== undefined) resolve(reply.url);
      else reject(new Error(`wasm.resolve gave nothing for ${asset}.`));
    });
    port.post({ type: 'wasm', asset });
  });
}

async function handle(port: Link, message: Exclude<ToReader, { type: 'wasm' }>): Promise<void> {
  if (message.type === 'open') {
    configure({
      workers: { enabled: false },
      wasm: {
        ...(message.wasm.baseUrl === undefined ? {} : { baseUrl: message.wasm.baseUrl }),
        ...(message.wasm.resolve ? { resolve: (asset: string) => requestWasm(port, asset) } : {}),
      },
    });
    reader = await PageReader.open(message.pdf, message.language, message.options);
    port.post({ type: 'opened' });
    return;
  }
  if (!reader) throw new Error('No document is open in this worker.');
  port.post({ type: 'page', page: reader.read(message.index) });
}

// The engine writes notes such as "Empty page!!" to the console.
console.warn = () => undefined;

void connect<ToReader, FromReader>().then((port) => {
  port.listen((message) => {
    if (message.type === 'wasm') {
      wasmRequests.get(message.asset)?.(message);
      return;
    }
    handle(port, message).catch((error: unknown) => {
      port.post({ type: 'error', error: serializeError(error) });
    });
  });
  port.post({ type: 'ready' });
});
