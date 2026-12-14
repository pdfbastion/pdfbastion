/**
 * Reads pages in workers, several at once, or one after the other on this thread when workers are
 * disabled or cannot start.
 */
import { PdfBastionError, type WarningCode } from '@pdfbastion/core';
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

import { PageReader, type PageText, type ReadOptions } from './page-reader.ts';
import type { FromReader, ToReader } from './protocol.ts';

/** @internal */
export interface ReadRequest {
  /** A document that opens without a password. */
  readonly pdf: Uint8Array;
  readonly language: Uint8Array;
  readonly options: ReadOptions;
  /** 0-based. */
  readonly indexes: readonly number[];
  readonly signal: AbortSignal;
  /** Called after each page. */
  readonly onPage: () => void;
  readonly warn: (code: WarningCode, message: string) => void;
}

type Reader = WorkerHandle<ToReader, FromReader>;

/** Workers cannot start here: read on this thread. */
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

function aborted(signal: AbortSignal): Error {
  return signal.reason instanceof Error
    ? signal.reason
    : new PdfBastionError('ABORTED', 'The run was aborted.');
}

async function answerWasm(reader: Reader, asset: string): Promise<void> {
  try {
    reader.post({ type: 'wasm', asset, ...(await resolveWasm(asset)) }, []);
  } catch (error) {
    reader.post({ type: 'wasm', asset, error: serializeError(error) }, []);
  }
}

function inWorkers(request: ReadRequest, spawn: () => Reader): Promise<PageText[]> {
  const { pdf, language, options, indexes, signal } = request;
  return new Promise((resolve, reject) => {
    const readers: Reader[] = [];
    const queue = [...indexes];
    const pages: PageText[] = [];
    const stop = (): void => {
      signal.removeEventListener('abort', onAbort);
      clearTimeout(readyTimer);
      for (const reader of readers) reader.terminate();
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

    const next = (reader: Reader): void => {
      const index = queue.shift();
      if (index !== undefined) reader.post({ type: 'read', index }, []);
    };
    let starting = Math.min(getConfig().workers.max, indexes.length);
    for (let i = starting; i > 0; i -= 1) {
      let reader: Reader;
      try {
        reader = spawn();
      } catch (cause) {
        fail(new Unavailable('Workers cannot start here.', { cause }));
        return;
      }
      readers.push(reader);
      let ready = false;
      reader.onFailure = (cause) => {
        fail(
          ready
            ? new PdfBastionError('WORKER_FAILED', 'A recognition worker stopped unexpectedly.', {
                cause,
              })
            : new Unavailable('Workers cannot start here.', { cause }),
        );
      };
      reader.onMessage = (message) => {
        switch (message.type) {
          case 'ready':
            ready = true;
            starting -= 1;
            if (starting === 0) clearTimeout(readyTimer);
            // Each worker gets its own copy.
            reader.post({ type: 'open', pdf, language, options, wasm: wasmSettings() }, []);
            return;
          case 'wasm':
            void answerWasm(reader, message.asset);
            return;
          case 'opened':
            next(reader);
            return;
          case 'page':
            pages.push(message.page);
            request.onPage();
            if (pages.length === indexes.length) {
              stop();
              resolve(pages);
            } else next(reader);
            return;
          case 'error':
            fail(deserializeError(message.error));
        }
      };
    }
  });
}

async function onThisThread(request: ReadRequest): Promise<PageText[]> {
  const { signal } = request;
  const reader = await PageReader.open(request.pdf, request.language, request.options);
  try {
    const pages: PageText[] = [];
    for (const index of request.indexes) {
      // Let the abort signal, the timeout and the page's own events through between two pages.
      await new Promise((resolve) => setTimeout(resolve, 0));
      if (signal.aborted) throw aborted(signal);
      pages.push(reader.read(index));
      request.onPage();
    }
    return pages;
  } finally {
    reader.close();
  }
}

/** The words of the pages, in page order. @internal */
export async function readPages(request: ReadRequest): Promise<PageText[]> {
  const spawn = getConfig().workers.enabled ? await detectSpawner(script) : undefined;
  if (request.signal.aborted) throw aborted(request.signal);
  let pages: PageText[] | undefined;
  if (spawn) {
    try {
      // The script answers with this package's messages, not those of the pool.
      pages = await inWorkers(request, spawn as unknown as () => Reader);
    } catch (error) {
      if (!(error instanceof Unavailable)) throw error;
      request.warn(
        'WORKERS_UNAVAILABLE',
        'Workers could not start in this environment; the pages are read on this thread.',
      );
    }
  }
  pages ??= await onThisThread(request);
  return pages.sort((a, b) => a.index - b.index);
}
