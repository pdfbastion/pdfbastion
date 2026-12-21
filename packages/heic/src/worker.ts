/**
 * The worker of `@pdfbastion/heic` (Web Worker or Node `worker_threads`): converts the photos it is
 * given, one after the other. Built as `dist/worker.js`, started by `convert.ts`.
 */
import { configure } from '@pdfbastion/core';
import {
  connect,
  deserializeError,
  type Port,
  serializeError,
} from '@pdfbastion/core/internal/worker';

import { convertPhoto } from './photo.ts';
import type { FromConverter, ToConverter } from './protocol.ts';

/** This worker's link to the thread that started it. */
type Link = Port<ToConverter, FromConverter>;

const wasmRequests = new Map<string, (reply: ToConverter & { type: 'wasm' }) => void>();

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

async function convert(port: Link, message: ToConverter & { type: 'convert' }): Promise<void> {
  const { baseUrl, resolve } = message.wasm;
  configure({
    workers: { enabled: false },
    wasm: {
      ...(baseUrl === undefined ? {} : { baseUrl }),
      ...(resolve ? { resolve: (asset: string) => requestWasm(port, asset) } : {}),
    },
  });
  const bytes = await convertPhoto(message.bytes);
  port.post({ type: 'converted', index: message.index, bytes }, [bytes.buffer]);
}

void connect<ToConverter, FromConverter>().then((port) => {
  port.listen((message) => {
    if (message.type === 'wasm') {
      wasmRequests.get(message.asset)?.(message);
      return;
    }
    convert(port, message).catch((error: unknown) => {
      port.post({ type: 'error', error: serializeError(error) });
    });
  });
  port.post({ type: 'ready' });
});
