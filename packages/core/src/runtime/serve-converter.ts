/** The worker's side of `convert-files.ts`: converts the files it is given, one after the other. */
import { configure } from '../config.ts';
import type { ConvertFile, FromConverter, ToConverter } from './convert-files.ts';
import { deserializeError, serializeError, transferable } from './protocol.ts';
import { connect, type Port } from './serve-worker.ts';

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

async function convert(
  port: Link,
  message: ToConverter & { type: 'convert' },
  convertFile: ConvertFile,
): Promise<void> {
  const { baseUrl, resolve } = message.wasm;
  configure({
    workers: { enabled: false },
    limits: { maxPages: message.maxPages },
    wasm: {
      ...(baseUrl === undefined ? {} : { baseUrl }),
      ...(resolve ? { resolve: (asset: string) => requestWasm(port, asset) } : {}),
    },
  });
  // An abort stops this worker.
  const images = await convertFile(message.bytes, () => Promise.resolve());
  port.post({ type: 'converted', index: message.index, images }, transferable(images));
}

/** Makes this worker one of a plugin that reads a picture format. @internal */
export function serveConverter(convertFile: ConvertFile): void {
  void connect<ToConverter, FromConverter>().then((port) => {
    port.listen((message) => {
      if (message.type === 'wasm') {
        wasmRequests.get(message.asset)?.(message);
        return;
      }
      convert(port, message, convertFile).catch((error: unknown) => {
        port.post({ type: 'error', error: serializeError(error) });
      });
    });
    port.post({ type: 'ready' });
  });
}
