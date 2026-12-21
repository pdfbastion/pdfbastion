/**
 * Converts photos in workers, several at once, or one after the other on this thread when workers
 * are disabled or cannot start.
 */
import { type ImageConverterContext, PdfBastionError } from '@pdfbastion/core';
import {
  deserializeError,
  detectSpawner,
  getConfig,
  READY_TIMEOUT_MS,
  resolveWasm,
  serializeError,
  type WorkerHandle,
  type WorkerScript,
  wasmSettings,
} from '@pdfbastion/core/internal/worker';

import type { FromConverter, ToConverter } from './protocol.ts';

type Converter = WorkerHandle<ToConverter, FromConverter>;

/** Workers cannot start here: convert on this thread. */
class Unavailable extends Error {
  override readonly name = 'Unavailable';
}

const script: WorkerScript = {
  plugins: [],
  // Literal `new Worker(new URL(…, import.meta.url))` so bundlers (Vite, webpack, Rollup) detect
  // and emit the worker file.
  browser: () => new Worker(new URL('./worker.js', import.meta.url), { type: 'module' }),
  // Built: dist/worker.js next to this file. From source (tests; Node strips types): worker.ts.
  // Kept out of bundlers' sight, like core's own Node worker URL (see its runtime/pool.ts).
  node: () =>
    new globalThis.URL(
      import.meta.url.endsWith('.ts') ? './worker.ts' : './worker.js',
      import.meta.url,
    ),
};

/** A photo of 12 million pixels takes about 100 MB while it is converted. */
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
  photos: readonly Uint8Array[],
  signal: AbortSignal,
  spawn: () => Converter,
): Promise<Uint8Array[]> {
  return new Promise((resolve, reject) => {
    const converters: Converter[] = [];
    const queue = [...photos.keys()];
    const out: Uint8Array[] = [];
    let left = photos.length;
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
      const bytes = index === undefined ? undefined : photos[index];
      if (index === undefined || !bytes) return;
      // The worker gets its own copy: the file may be read again, on this thread.
      converter.post({ type: 'convert', index, bytes, wasm: wasmSettings() }, []);
    };
    let starting = Math.min(getConfig().workers.max, MOST_AT_ONCE, photos.length);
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
            ? new PdfBastionError('WORKER_FAILED', 'A HEIC worker stopped unexpectedly.', { cause })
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
            out[message.index] = message.bytes;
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

/** @internal */
export async function convertPhotos(
  photos: readonly Uint8Array[],
  { signal, warn }: ImageConverterContext,
): Promise<Uint8Array[]> {
  const spawn = getConfig().workers.enabled ? await detectSpawner(script) : undefined;
  if (signal.aborted) throw aborted(signal);
  if (spawn) {
    try {
      // The script answers with this package's messages, not those of the pool.
      return await inWorkers(photos, signal, spawn as unknown as () => Converter);
    } catch (error) {
      if (!(error instanceof Unavailable)) throw error;
      warn(
        'WORKERS_UNAVAILABLE',
        'Workers could not start in this environment; the photos are converted on this thread.',
      );
    }
  }
  const { convertPhoto } = await import('./photo.ts');
  const out: Uint8Array[] = [];
  for (const photo of photos) {
    // Let the abort signal and the page's own events through between two photos.
    await new Promise((resolve) => setTimeout(resolve, 0));
    if (signal.aborted) throw aborted(signal);
    out.push(await convertPhoto(photo));
  }
  return out;
}
