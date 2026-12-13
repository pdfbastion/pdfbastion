/**
 * Worker pool (spec §7.2): Web Workers in browsers, `worker_threads` in Node. One job per
 * worker at a time; engines stay loaded between jobs; idle workers are terminated. Aborting
 * a running job terminates its worker, which frees all of its memory.
 */
import type { Progress } from '../api/pipeline.ts';
import type { PdfBastionPlugin } from '../api/plugin.ts';
import type { PdfBastionWarning } from '../api/results.ts';
import type { RecipeResult } from '../api/run.ts';
import { PdfBastionError } from '../errors.ts';
import {
  deserializeError,
  serializeError,
  type RunMessage,
  type ToWorkerMessage,
  type WorkerMessage,
} from './protocol.ts';

/** A started worker, whatever the platform. @internal */
export interface WorkerHandle<In = ToWorkerMessage, Out = WorkerMessage> {
  post(message: In, transfer: ArrayBuffer[]): void;
  terminate(): void;
  /** Node: let the process exit while the worker is idle. */
  idle(isIdle: boolean): void;
  onMessage: (message: Out) => void;
  onFailure: (error: unknown) => void;
}

/** @internal */
export type Spawner = () => WorkerHandle;

/** Thrown when workers cannot start here; the caller then runs inline. @internal */
export class WorkersUnavailableError extends Error {
  override readonly name = 'WorkersUnavailableError';
}

/** @internal */
export const READY_TIMEOUT_MS = 30_000;

function noop(): void {
  // replaced by the pool
}

interface NodeWorker {
  postMessage(message: unknown, transfer?: readonly ArrayBuffer[]): void;
  terminate(): Promise<number>;
  ref(): void;
  unref(): void;
  on(event: 'message', handler: (message: WorkerMessage) => void): void;
  on(event: 'error' | 'messageerror', handler: (error: unknown) => void): void;
  on(event: 'exit', handler: (code: number) => void): void;
}

type NodeWorkerConstructor = new (url: URL) => NodeWorker;

function nodeWorkerUrl(): URL {
  // Built: dist/<chunk>.js sits next to dist/worker.js. From source (tests; Node strips types):
  // src/runtime/pool.ts → src/worker.ts. Kept out of bundlers' sight (`globalThis.URL` is not
  // the `new URL(…, import.meta.url)` they look for): they copy a literal one into browser builds
  // as an unused asset, and Turbopack fails to resolve a non-literal one when the package is not
  // under node_modules (workspace links).
  const file = import.meta.url.endsWith('.ts') ? '../worker.ts' : './worker.js';
  return new globalThis.URL(file, import.meta.url);
}

/**
 * A worker script that replaces core's in the pool: it registers plugins in the worker, so their
 * operations can run there. Set with `useWorkerScript()`. @internal
 */
export interface WorkerScript {
  /** The plugins the script registers (the same objects as on this thread). */
  readonly plugins: readonly PdfBastionPlugin[];
  /**
   * Starts the script in a browser. Write `new Worker(new URL('./worker.js', import.meta.url),
   * { type: 'module' })` literally in the calling package, so bundlers emit the file.
   */
  readonly browser: () => Worker;
  /** The script's URL for Node `worker_threads`. */
  readonly node: () => URL;
}

function nodeSpawner(WorkerClass: NodeWorkerConstructor, url: () => URL): Spawner {
  return () => {
    const worker = new WorkerClass(url());
    const handle: WorkerHandle = {
      post: (message, transfer) => {
        worker.postMessage(message, transfer);
      },
      terminate: () => {
        handle.onMessage = noop;
        handle.onFailure = noop;
        void worker.terminate();
      },
      idle: (isIdle) => {
        if (isIdle) worker.unref();
        else worker.ref();
      },
      onMessage: noop,
      onFailure: noop,
    };
    worker.on('message', (message) => {
      handle.onMessage(message);
    });
    worker.on('error', (error) => {
      handle.onFailure(error);
    });
    worker.on('messageerror', (error) => {
      handle.onFailure(error);
    });
    worker.on('exit', (code) => {
      handle.onFailure(new Error(`Worker exited with code ${code}.`));
    });
    return handle;
  };
}

/** Core's worker script. */
function coreWorker(): Worker {
  // Literal `new Worker(new URL(…, import.meta.url))` so bundlers (Vite, webpack, Rollup)
  // detect and emit the worker file.
  return new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
}

function browserSpawner(create: () => Worker): Spawner {
  return () => {
    const worker = create();
    const handle: WorkerHandle = {
      post: (message, transfer) => {
        worker.postMessage(message, transfer);
      },
      terminate: () => {
        handle.onMessage = noop;
        handle.onFailure = noop;
        worker.terminate();
      },
      idle: noop,
      onMessage: noop,
      onFailure: noop,
    };
    worker.onmessage = (event: MessageEvent<WorkerMessage>) => {
      handle.onMessage(event.data);
    };
    worker.onerror = (event: ErrorEvent) => {
      event.preventDefault();
      handle.onFailure(new Error(event.message || 'Worker failed to load.'));
    };
    worker.onmessageerror = () => {
      handle.onFailure(new Error('Worker message could not be read.'));
    };
    return handle;
  };
}

/** The platform's way to start workers, or `undefined` when there is none. @internal */
export async function detectSpawner(script?: WorkerScript): Promise<Spawner | undefined> {
  const proc = (globalThis as { process?: { versions?: { node?: string } } }).process;
  if (typeof proc?.versions?.node === 'string') {
    try {
      const specifier = 'node:worker_threads';
      const module = (await import(/* webpackIgnore: true */ /* @vite-ignore */ specifier)) as {
        Worker?: NodeWorkerConstructor;
      };
      return module.Worker ? nodeSpawner(module.Worker, script?.node ?? nodeWorkerUrl) : undefined;
    } catch {
      return undefined;
    }
  }
  return typeof Worker === 'function' ? browserSpawner(script?.browser ?? coreWorker) : undefined;
}

/** @internal */
export interface JobRequest {
  readonly message: Omit<RunMessage, 'id'>;
  readonly transfer: ArrayBuffer[];
  readonly onProgress?: ((progress: Progress) => void) | undefined;
  readonly onWarning?: ((warning: PdfBastionWarning) => void) | undefined;
  /** Locate a WASM asset the worker asked for (`wasm.resolve` on this thread). */
  readonly resolveWasm?:
    | ((asset: string) => Promise<{ readonly bytes?: Uint8Array; readonly url?: string }>)
    | undefined;
  readonly signal?: AbortSignal | undefined;
  /** Rejects with this error (and terminates the worker) after `timeoutMs`. */
  readonly timeout?: { readonly ms: number; readonly error: () => Error } | undefined;
  readonly abortError: () => Error;
}

interface Job extends JobRequest {
  readonly id: number;
  resolve(result: RecipeResult): void;
  reject(error: unknown): void;
  slot: Slot | undefined;
  settled: boolean;
  cleanup: () => void;
}

interface Slot {
  readonly handle: WorkerHandle;
  ready: boolean;
  job: Job | undefined;
  idleTimer: ReturnType<typeof setTimeout> | undefined;
}

/** @internal */
export interface PoolSettings {
  readonly max: number;
  readonly idleTimeoutMs: number;
}

/** @internal */
export class WorkerPool {
  readonly #spawn: Spawner;
  readonly #settings: () => PoolSettings;
  readonly #slots: Slot[] = [];
  readonly #queue: Job[] = [];
  #nextId = 1;

  constructor(spawn: Spawner, settings: () => PoolSettings) {
    this.#spawn = spawn;
    this.#settings = settings;
  }

  /** Number of live workers, busy workers and queued jobs (tests, diagnostics). */
  get stats(): { workers: number; busy: number; queued: number } {
    return {
      workers: this.#slots.length,
      busy: this.#slots.filter((s) => s.job !== undefined).length,
      queued: this.#queue.length,
    };
  }

  run(request: JobRequest): Promise<RecipeResult> {
    return new Promise<RecipeResult>((resolve, reject) => {
      const job: Job = {
        ...request,
        id: this.#nextId++,
        resolve,
        reject,
        slot: undefined,
        settled: false,
        cleanup: noop,
      };
      if (request.signal?.aborted) {
        reject(request.abortError());
        return;
      }
      const onAbort = (): void => {
        this.#fail(job, request.abortError(), true);
      };
      request.signal?.addEventListener('abort', onAbort, { once: true });
      const timer =
        request.timeout === undefined
          ? undefined
          : setTimeout(() => {
              this.#fail(job, request.timeout?.error() ?? request.abortError(), true);
            }, request.timeout.ms);
      job.cleanup = () => {
        request.signal?.removeEventListener('abort', onAbort);
        if (timer !== undefined) clearTimeout(timer);
      };
      this.#queue.push(job);
      this.#pump();
    });
  }

  /** Terminate every worker; queued and running jobs are rejected. */
  terminate(): void {
    for (const job of [...this.#queue])
      this.#fail(job, new PdfBastionError('ABORTED', 'The worker pool was shut down.'), false);
    for (const slot of [...this.#slots]) {
      if (slot.job)
        this.#fail(
          slot.job,
          new PdfBastionError('ABORTED', 'The worker pool was shut down.'),
          true,
        );
      else this.#remove(slot);
    }
  }

  #pump(): void {
    const { max } = this.#settings();
    while (this.#queue.length > 0) {
      let slot = this.#slots.find((s) => s.ready && s.job === undefined);
      if (!slot) {
        if (this.#slots.length >= max) return;
        slot = this.#start();
        if (!slot) return;
      }
      const job = this.#queue.shift();
      if (!job) return;
      this.#assign(slot, job);
    }
  }

  #start(): Slot | undefined {
    let handle: WorkerHandle;
    try {
      handle = this.#spawn();
    } catch (cause) {
      this.#unavailable(cause);
      return undefined;
    }
    const slot: Slot = { handle, ready: false, job: undefined, idleTimer: undefined };
    this.#slots.push(slot);
    const readyTimer = setTimeout(() => {
      if (!slot.ready) handle.onFailure(new Error('Worker did not start in time.'));
    }, READY_TIMEOUT_MS);
    (readyTimer as { unref?: () => void }).unref?.();
    handle.onMessage = (message) => {
      if (message.type === 'ready') {
        clearTimeout(readyTimer);
        slot.ready = true;
        if (slot.job) this.#send(slot, slot.job);
        else this.#release(slot);
        return;
      }
      this.#onMessage(slot, message);
    };
    handle.onFailure = (cause) => {
      clearTimeout(readyTimer);
      if (!slot.ready) {
        this.#remove(slot);
        this.#unavailable(cause);
        return;
      }
      const job = slot.job;
      this.#remove(slot);
      if (job) {
        this.#settle(job, () => {
          job.reject(
            new PdfBastionError(
              'WORKER_FAILED',
              'The worker running this job stopped unexpectedly.',
              { cause },
            ),
          );
        });
      }
      this.#pump();
    };
    return slot;
  }

  /** Workers cannot start in this environment: hand every waiting job back for inline runs. */
  #unavailable(cause: unknown): void {
    for (const slot of [...this.#slots]) {
      if (!slot.ready) {
        const job = slot.job;
        this.#remove(slot);
        if (job)
          this.#settle(job, () => {
            job.reject(new WorkersUnavailableError('Workers cannot start here.', { cause }));
          });
      }
    }
    if (this.#slots.length === 0) {
      for (const job of this.#queue.splice(0)) {
        this.#settle(job, () => {
          job.reject(new WorkersUnavailableError('Workers cannot start here.', { cause }));
        });
      }
    }
  }

  #assign(slot: Slot, job: Job): void {
    if (slot.idleTimer !== undefined) clearTimeout(slot.idleTimer);
    slot.idleTimer = undefined;
    slot.job = job;
    job.slot = slot;
    slot.handle.idle(false);
    if (slot.ready) this.#send(slot, job);
  }

  #send(slot: Slot, job: Job): void {
    try {
      slot.handle.post({ ...job.message, id: job.id }, job.transfer);
    } catch (cause) {
      this.#fail(
        job,
        new PdfBastionError('WORKER_FAILED', 'Could not send the job to a worker.', { cause }),
        true,
      );
    }
  }

  #onMessage(slot: Slot, message: WorkerMessage): void {
    const job = slot.job;
    if (!job || message.type === 'ready' || message.id !== job.id) return;
    switch (message.type) {
      case 'progress':
        job.onProgress?.(message.progress);
        return;
      case 'warning':
        job.onWarning?.(message.warning);
        return;
      case 'wasm':
        this.#answerWasm(slot, job, message.asset);
        return;
      case 'result':
        this.#settle(job, () => {
          job.resolve(message.result);
        });
        this.#release(slot);
        return;
      case 'error':
        this.#settle(job, () => {
          job.reject(deserializeError(message.error));
        });
        this.#release(slot);
        return;
      case 'opened':
      case 'value':
        return; // document workers only
    }
  }

  #answerWasm(slot: Slot, job: Job, asset: string): void {
    const reply = (
      answer: Omit<ToWorkerMessage & { type: 'wasm' }, 'type' | 'id' | 'asset'>,
    ): void => {
      if (slot.job !== job) return; // the job ended meanwhile
      try {
        slot.handle.post({ type: 'wasm', id: job.id, asset, ...answer }, []);
      } catch (cause) {
        this.#fail(
          job,
          new PdfBastionError('WORKER_FAILED', 'Could not send a WASM asset to a worker.', {
            cause,
          }),
          true,
        );
      }
    };
    if (!job.resolveWasm) {
      reply({ error: serializeError(new PdfBastionError('INTERNAL', 'No WASM resolver.')) });
      return;
    }
    job.resolveWasm(asset).then(
      (located) => {
        reply(located);
      },
      (error: unknown) => {
        reply({ error: serializeError(error) });
      },
    );
  }

  /** Reject a job; a running job's worker is terminated (that is what frees its memory). */
  #fail(job: Job, error: unknown, terminate: boolean): void {
    if (job.settled) return;
    const queued = this.#queue.indexOf(job);
    if (queued >= 0) this.#queue.splice(queued, 1);
    const slot = job.slot;
    this.#settle(job, () => {
      job.reject(error);
    });
    if (slot && terminate) {
      this.#remove(slot);
      this.#pump();
    }
  }

  #settle(job: Job, done: () => void): void {
    if (job.settled) return;
    job.settled = true;
    job.cleanup();
    done();
  }

  #release(slot: Slot): void {
    if (slot.job) slot.job.slot = undefined;
    slot.job = undefined;
    const { max, idleTimeoutMs } = this.#settings();
    if (this.#queue.length > 0 && this.#slots.length <= max) {
      this.#pump();
      if (slot.job) return;
    }
    if (this.#slots.length > max) {
      this.#remove(slot);
      return;
    }
    slot.handle.idle(true);
    slot.idleTimer = setTimeout(() => {
      if (slot.job === undefined) this.#remove(slot);
    }, idleTimeoutMs);
    (slot.idleTimer as { unref?: () => void }).unref?.();
  }

  #remove(slot: Slot): void {
    const index = this.#slots.indexOf(slot);
    if (index >= 0) this.#slots.splice(index, 1);
    if (slot.idleTimer !== undefined) clearTimeout(slot.idleTimer);
    slot.idleTimer = undefined;
    if (slot.job) slot.job.slot = undefined;
    slot.job = undefined;
    slot.handle.terminate();
  }
}
