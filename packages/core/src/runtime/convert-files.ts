/**
 * What the plugins that read other picture formats share: files are converted in workers of the
 * plugin, several at once, or one after the other on this thread when workers are disabled or cannot
 * start.
 */
import type { ImageConverterContext } from '../api/plugin.ts';
import { getConfig } from '../config.ts';
import { PdfBastionError } from '../errors.ts';
import { detectSpawner, READY_TIMEOUT_MS, type WorkerHandle, type WorkerScript } from './pool.ts';
import {
  deserializeError,
  type SerializedError,
  serializeError,
  type WasmSettings,
} from './protocol.ts';
import { resolveWasm, wasmSettings } from './run.ts';

/** Messages to the workers of a plugin. @internal */
export type ToConverter =
  | {
      readonly type: 'convert';
      readonly index: number;
      readonly bytes: Uint8Array;
      readonly wasm: WasmSettings;
      readonly maxPages: number;
    }
  /** Answer to a `wasm` message: the file's bytes or absolute URL. */
  | {
      readonly type: 'wasm';
      readonly asset: string;
      readonly bytes?: Uint8Array;
      readonly url?: string;
      readonly error?: SerializedError;
    };

/** Messages from the workers of a plugin. @internal */
export type FromConverter =
  | { readonly type: 'ready' }
  | { readonly type: 'converted'; readonly index: number; readonly images: readonly Uint8Array[] }
  /** Locate a WASM file with the calling thread's `wasm.resolve`. */
  | { readonly type: 'wasm'; readonly asset: string }
  | { readonly type: 'error'; readonly error: SerializedError };

/** One file to its images, JPEG or PNG. `check` throws when the run was aborted. @internal */
export type ConvertFile = (
  bytes: Uint8Array,
  check: () => Promise<void>,
) => Promise<readonly Uint8Array<ArrayBuffer>[]>;

/** @internal */
export interface ConverterSource {
  /** Name of the format, for messages. */
  readonly format: string;
  /** The worker script of the plugin, which calls `serveConverter()`. */
  readonly script: WorkerScript;
  /** The same conversion, on this thread. */
  readonly load: () => Promise<ConvertFile>;
}

type Converter = WorkerHandle<ToConverter, FromConverter>;

/** Workers cannot start here: convert on this thread. */
class Unavailable extends Error {
  override readonly name = 'Unavailable';
}

/** A picture of 12 million pixels takes about 100 MB while it is converted. */
const MOST_AT_ONCE = 4;

function aborted(signal: AbortSignal): Error {
  return signal.reason instanceof PdfBastionError
    ? signal.reason
    : new PdfBastionError('ABORTED', 'The run was aborted.');
}

async function answerWasm(converter: Converter, asset: string): Promise<void> {
  try {
    converter.post({ type: 'wasm', asset, ...(await resolveWasm(asset)) }, []);
  } catch (error) {
    converter.post({ type: 'wasm', asset, error: serializeError(error) }, []);
  }
}

function inWorkers(
  files: readonly Uint8Array[],
  format: string,
  signal: AbortSignal,
  spawn: () => Converter,
): Promise<(readonly Uint8Array[])[]> {
  return new Promise((resolve, reject) => {
    const converters: Converter[] = [];
    const queue = [...files.keys()];
    const out: (readonly Uint8Array[])[] = [];
    let left = files.length;
    const stop = (): void => {
      signal.removeEventListener('abort', onAbort);
      clearTimeout(readyTimer);
      for (const converter of converters) converter.terminate();
    };
    const fail = (error: Error): void => {
      stop();
      reject(error);
    };
    const onAbort = (): void => {
      fail(aborted(signal));
    };
    const readyTimer = setTimeout(() => {
      fail(new Unavailable('Workers did not start in time.'));
    }, READY_TIMEOUT_MS);
    signal.addEventListener('abort', onAbort, { once: true });

    const next = (converter: Converter): void => {
      const index = queue.shift();
      const bytes = index === undefined ? undefined : files[index];
      if (index === undefined || !bytes) return;
      // The worker gets its own copy: the file may be read again, on this thread.
      converter.post(
        {
          type: 'convert',
          index,
          bytes,
          wasm: wasmSettings(),
          maxPages: getConfig().limits.maxPages,
        },
        [],
      );
    };
    let starting = Math.min(getConfig().workers.max, MOST_AT_ONCE, files.length);
    for (let i = starting; i > 0; i -= 1) {
      let converter: Converter;
      try {
        converter = spawn();
      } catch (cause) {
        fail(new Unavailable('Workers cannot start here.', { cause }));
        return;
      }
      converters.push(converter);
      let ready = false;
      converter.onFailure = (cause) => {
        fail(
          ready
            ? new PdfBastionError('WORKER_FAILED', `A ${format} worker stopped unexpectedly.`, {
                cause,
              })
            : new Unavailable('Workers cannot start here.', { cause }),
        );
      };
      converter.onMessage = (message) => {
        switch (message.type) {
          case 'ready':
            ready = true;
            starting -= 1;
            if (starting === 0) clearTimeout(readyTimer);
            next(converter);
            return;
          case 'wasm':
            void answerWasm(converter, message.asset);
            return;
          case 'converted':
            out[message.index] = message.images;
            left -= 1;
            if (left === 0) {
              stop();
              resolve(out);
            } else next(converter);
            return;
          case 'error':
            fail(deserializeError(message.error));
        }
      };
    }
  });
}

/**
 * The images of each file, converted by the workers of a plugin.
 *
 * @internal
 */
export async function convertFiles(
  files: readonly Uint8Array[],
  { signal, warn }: ImageConverterContext,
  { format, script, load }: ConverterSource,
): Promise<(readonly Uint8Array[])[]> {
  const spawn = getConfig().workers.enabled ? await detectSpawner(script) : undefined;
  if (signal.aborted) throw aborted(signal);
  if (spawn) {
    try {
      // The script answers with the messages above, not those of the pool.
      return await inWorkers(files, format, signal, spawn as unknown as () => Converter);
    } catch (error) {
      if (!(error instanceof Unavailable)) throw error;
      warn(
        'WORKERS_UNAVAILABLE',
        `Workers could not start in this environment; ${format} images are converted on this thread.`,
      );
    }
  }
  const convert = await load();
  // Let the abort signal and the page's own events through between two images.
  const check = async (): Promise<void> => {
    await new Promise((resolve) => setTimeout(resolve, 0));
    if (signal.aborted) throw aborted(signal);
  };
  const out: (readonly Uint8Array[])[] = [];
  for (const file of files) {
    await check();
    out.push(await convert(file, check));
  }
  return out;
}
