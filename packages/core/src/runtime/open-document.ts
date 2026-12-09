/**
 * `openDocument()`: each open document lives in a worker of its own, started here and terminated
 * by `close()`, which frees all of its memory. Without workers it lives on this thread.
 */
import { getConfig } from '../config.ts';
import { PdfBastionError } from '../errors.ts';
import type { DocumentAnswer, DocumentRequest } from './document-session.ts';
import { abortError, timeoutError } from './execute.ts';
import { detectSpawner, READY_TIMEOUT_MS, type WorkerHandle } from './pool.ts';
import { deserializeError, serializeError, type WorkerMessage } from './protocol.ts';
import { resolveWasm, wasmSettings } from './run.ts';

/** Where a document lives. @internal */
export interface DocumentBackend {
  readonly pageCount: number;
  call(request: DocumentRequest, signal: AbortSignal | undefined): Promise<DocumentAnswer>;
  close(): void;
}

/**
 * Start `start()` unless the signal already aborted; rejects with `ABORTED` when it aborts, or
 * past `limits.timeoutMs`. The work itself goes on: its late result is dropped.
 */
function guarded<T>(start: () => Promise<T>, signal: AbortSignal | undefined): Promise<T> {
  if (signal?.aborted) return Promise.reject(abortError());
  const work = start();
  const timeoutMs = getConfig().limits.timeoutMs;
  if (signal === undefined && timeoutMs === undefined) return work;
  return new Promise<T>((resolve, reject) => {
    const onAbort = (): void => {
      done();
      reject(abortError());
    };
    const timer =
      timeoutMs === undefined
        ? undefined
        : setTimeout(() => {
            done();
            reject(timeoutError(timeoutMs));
          }, timeoutMs);
    const done = (): void => {
      if (timer !== undefined) clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    work.then(
      (value) => {
        done();
        resolve(value);
      },
      (error: unknown) => {
        done();
        reject(error instanceof Error ? error : new Error(String(error)));
      },
    );
  });
}

async function inlineBackend(bytes: Uint8Array, password: string | undefined) {
  const { DocumentSession } = await import('./document-session.ts');
  const session = await DocumentSession.open(bytes, password);
  let closed = false;
  return {
    pageCount: session.pageCount,
    call: (request: DocumentRequest, signal: AbortSignal | undefined) => {
      if (closed) return Promise.reject(closedError());
      const check = (): void => {
        if (signal?.aborted) throw abortError();
      };
      return guarded(() => session.call(request, check), signal);
    },
    close: () => {
      closed = true;
      session.close();
    },
  } satisfies DocumentBackend;
}

function closedError(): PdfBastionError {
  return new PdfBastionError('INVALID_ARGUMENT', 'The document is closed.');
}

interface Pending {
  resolve(value: unknown): void;
  reject(error: unknown): void;
}

/** Thrown while starting: workers cannot run here, so the document opens on this thread. */
class Unavailable extends Error {}

/** Start a worker and open the document in it; rejects with `Unavailable` if it cannot start. */
async function workerBackend(
  handle: WorkerHandle,
  bytes: Uint8Array,
  password: string | undefined,
): Promise<DocumentBackend> {
  const pending = new Map<number, Pending>();
  let nextId = 1;
  let failure: PdfBastionError | undefined;
  let ready = false;
  let closed = false;

  const fail = (error: PdfBastionError): void => {
    failure ??= error;
    for (const call of pending.values()) call.reject(error);
    pending.clear();
  };
  const idle = (): void => {
    handle.idle(pending.size === 0);
  };

  const started = new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Unavailable('The worker did not start in time.'));
    }, READY_TIMEOUT_MS);
    (timer as { unref?: () => void }).unref?.();
    handle.onMessage = (message: WorkerMessage) => {
      switch (message.type) {
        case 'ready':
          clearTimeout(timer);
          ready = true;
          resolve();
          return;
        case 'wasm':
          void resolveWasm(message.asset).then(
            (located) => {
              if (!closed)
                handle.post({ type: 'wasm', id: message.id, asset: message.asset, ...located }, []);
            },
            (error: unknown) => {
              if (closed) return;
              const reply = { type: 'wasm', id: message.id, asset: message.asset } as const;
              handle.post({ ...reply, error: serializeError(error) }, []);
            },
          );
          return;
        case 'opened':
        case 'value':
        case 'error': {
          const call = pending.get(message.id);
          if (!call) return;
          pending.delete(message.id);
          idle();
          if (message.type === 'error') call.reject(deserializeError(message.error));
          else call.resolve(message.type === 'opened' ? message.pageCount : message.value);
          return;
        }
        default:
          return; // progress and warnings belong to pipeline runs
      }
    };
    handle.onFailure = (cause) => {
      clearTimeout(timer);
      if (!ready) {
        reject(new Unavailable('Workers cannot start here.', { cause }));
        return;
      }
      fail(
        new PdfBastionError('WORKER_FAILED', 'The worker holding this document stopped.', {
          cause,
        }),
      );
    };
  });

  const send = (
    message: { readonly type: 'open' | 'call' } & Record<string, unknown>,
    buffers: ArrayBuffer[],
  ): Promise<unknown> => {
    if (closed) return Promise.reject(closedError());
    if (failure) return Promise.reject(failure);
    const id = nextId++;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      idle();
      try {
        handle.post({ ...message, id } as Parameters<WorkerHandle['post']>[0], buffers);
      } catch (cause) {
        pending.delete(id);
        idle();
        reject(
          new PdfBastionError('WORKER_FAILED', 'Could not reach the document worker.', { cause }),
        );
      }
    });
  };

  try {
    await started;
  } catch (error) {
    handle.terminate();
    throw error;
  }
  const config = getConfig();
  let pageCount: number;
  try {
    pageCount = (await send(
      {
        type: 'open',
        bytes,
        password,
        limits: { maxPages: config.limits.maxPages, maxInputBytes: config.limits.maxInputBytes },
        wasm: wasmSettings(),
      },
      [],
    )) as number;
  } catch (error) {
    closed = true;
    handle.terminate();
    throw error;
  }
  return {
    pageCount,
    call: (request, signal) =>
      guarded(() => send({ type: 'call', request }, []) as Promise<DocumentAnswer>, signal),
    close: () => {
      if (closed) return;
      closed = true;
      fail(closedError());
      handle.terminate();
    },
  };
}

/**
 * Open a document where it should live. The bytes are copied to the worker, not transferred:
 * they are still needed here if the worker cannot start.
 *
 * @internal
 */
export async function openBackend(
  bytes: Uint8Array,
  password: string | undefined,
): Promise<DocumentBackend> {
  if (getConfig().workers.enabled) {
    const spawn = await detectSpawner();
    if (spawn) {
      let handle: WorkerHandle | undefined;
      try {
        handle = spawn();
      } catch {
        handle = undefined;
      }
      if (handle) {
        try {
          return await workerBackend(handle, bytes, password);
        } catch (error) {
          if (!(error instanceof Unavailable)) throw error;
        }
      }
    }
  }
  return inlineBackend(bytes, password);
}
