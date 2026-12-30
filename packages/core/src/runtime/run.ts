/**
 * Runs a recipe in the worker pool when possible, inline otherwise.
 */
import type { Progress } from '../api/pipeline.ts';
import type { OperationDefinition } from '../api/plugin.ts';
import type { Recipe, RecipeV1 } from '../api/recipe.ts';
import type { RecipeResult } from '../api/run.ts';
import { getConfig } from '../config.ts';
import { abortError, execute, planRecipe, timeoutError, type ExecuteOptions } from './execute.ts';
import { transferable, type WasmSettings } from './protocol.ts';
import { detectSpawner, WorkerPool, type WorkerScript, WorkersUnavailableError } from './pool.ts';
import { convertImages } from './convert-images.ts';
import { readInput } from './read-input.ts';
import { isBuiltIn } from './registry.ts';

let pool: Promise<WorkerPool | undefined> | undefined;

/** The worker script registered with `useWorkerScript()`, if any. */
let script: WorkerScript | undefined;

/**
 * Runs the pool on another worker script, one that registers `script.plugins`: runs using only
 * core and these plugins then go to workers. Workers already started are stopped. The
 * `pdfbastion` package calls this with its own script.
 *
 * @internal
 */
export function useWorkerScript(next: WorkerScript): void {
  script = next;
  void shutdownWorkerPool();
}

/** Whether a step can run in the pool's workers. */
function inWorkers(definition: OperationDefinition): boolean {
  return (
    isBuiltIn(definition) ||
    (script?.plugins.some((plugin) => plugin.operations.includes(definition)) ?? false)
  );
}

function getPool(): Promise<WorkerPool | undefined> {
  pool ??= detectSpawner(script).then((spawn) =>
    spawn
      ? new WorkerPool(spawn, () => {
          const { max, idleTimeoutMs } = getConfig().workers;
          return { max, idleTimeoutMs };
        })
      : undefined,
  );
  return pool;
}

/** A URL made absolute against this page, so a worker resolves it the same way. */
function absolute(url: string | URL): string {
  const base = (globalThis as { location?: { href?: string } }).location?.href;
  try {
    return new URL(String(url), base).href;
  } catch {
    return String(url); // Node file path: read as is
  }
}

/** @internal */
export function wasmSettings(): WasmSettings {
  const { baseUrl, resolve } = getConfig().wasm;
  return {
    ...(baseUrl === undefined ? {} : { baseUrl: absolute(baseUrl) }),
    resolve: resolve !== undefined,
  };
}

/** Answer a worker's request for a WASM asset with this thread's `wasm.resolve`. @internal */
export async function resolveWasm(asset: string): Promise<{ bytes?: Uint8Array; url?: string }> {
  const resolve = getConfig().wasm.resolve;
  if (!resolve) return {};
  const located = await resolve(asset);
  return located instanceof Uint8Array ? { bytes: located } : { url: absolute(located) };
}

/** Pool counters, `undefined` before the first worker run (tests, diagnostics). @internal */
export async function workerPoolStats(): Promise<WorkerPool['stats'] | undefined> {
  return pool ? (await pool)?.stats : undefined;
}

/** Terminate the pool's workers (tests). @internal */
export async function shutdownWorkerPool(): Promise<void> {
  const current = pool;
  pool = undefined;
  (await current)?.terminate();
}

/** Progress reported to the caller never goes backwards, wherever the events come from. */
function monotonic(
  onProgress: ((p: Progress) => void) | undefined,
): ((p: Progress) => void) | undefined {
  if (!onProgress) return undefined;
  let last = 0;
  return (progress) => {
    last = Math.max(last, progress.percent);
    onProgress({ ...progress, percent: last });
  };
}

/** A signal that also aborts at the end of `limits.timeoutMs`. */
function withTimeout(signal: AbortSignal | undefined, ms: number | undefined): AbortSignal {
  const controller = new AbortController();
  signal?.addEventListener(
    'abort',
    () => {
      controller.abort(abortError());
    },
    { once: true, signal: controller.signal },
  );
  if (ms !== undefined) {
    const timer = setTimeout(() => {
      controller.abort(timeoutError(ms));
    }, ms) as unknown as { unref?: () => void };
    timer.unref?.();
  }
  return controller.signal;
}

/** @internal */
export async function run(
  recipe: Recipe | RecipeV1,
  options: ExecuteOptions,
): Promise<RecipeResult> {
  const config = getConfig();
  if (!config.workers.enabled) return execute(recipe, options);
  const secrets = options.secrets ?? {};
  // Validate everything before reading inputs, exactly as the inline executor does.
  const plan = planRecipe(recipe, options.inputs, secrets);
  // Plugins registered on this thread with use() are not loaded in the workers, unless the
  // worker script registers them too (useWorkerScript).
  if (!plan.steps.every((step) => inWorkers(step.definition))) return execute(recipe, options);
  const workers = await getPool();
  if (!workers) return execute(recipe, options);
  if (options.signal?.aborted) throw abortError();

  // Read the inputs here (I/O, not blocking) and hand their bytes over to the worker.
  const inputs: Record<string, Uint8Array> = {};
  const names: Record<string, string> = {};
  const fresh: Uint8Array[] = [];
  for (const input of plan.recipe.inputs) {
    const source = options.inputs[input.id];
    if (source === undefined) continue;
    const read = await readInput(source, config.limits.maxInputBytes);
    if (options.signal?.aborted) throw abortError();
    inputs[input.id] = read.bytes;
    if (read.name !== undefined) names[input.id] = read.name;
    // A caller's Uint8Array is copied; an ArrayBuffer input is transferred (documented on
    // BinaryInput); bytes read from a Blob, stream or file are ours to transfer.
    if (!(source instanceof Uint8Array)) fresh.push(read.bytes);
  }
  const timeoutMs = config.limits.timeoutMs;
  const started = performance.now();
  const images = plan.recipe.inputs.filter(({ id, kind }) => kind === 'image' && inputs[id]);
  const converted = await convertImages(
    images.map(({ id }) => inputs[id] ?? new Uint8Array()),
    {
      signal: withTimeout(options.signal, timeoutMs),
      warn: (code, message) => options.onWarning?.({ code, message }),
    },
  );
  const moreImages: Record<string, readonly Uint8Array[]> = {};
  for (const [i, { id }] of images.entries()) {
    const [bytes, ...others] = converted[i] ?? [];
    if (bytes === undefined || bytes === inputs[id]) continue;
    inputs[id] = bytes;
    if (others.length > 0) moreImages[id] = others;
    fresh.push(bytes, ...others);
  }
  if (options.signal?.aborted) throw abortError();

  const onProgress = monotonic(options.onProgress);
  try {
    return await workers.run({
      message: {
        type: 'run',
        recipe: plan.recipe,
        inputs,
        moreImages,
        names,
        secrets,
        limits: { maxPages: config.limits.maxPages, maxInputBytes: config.limits.maxInputBytes },
        wasm: wasmSettings(),
        progress: onProgress !== undefined,
        warnings: options.onWarning !== undefined,
      },
      transfer: transferable(fresh),
      onProgress,
      onWarning: options.onWarning,
      resolveWasm,
      signal: options.signal,
      timeout:
        timeoutMs === undefined
          ? undefined
          : {
              ms: Math.max(1, timeoutMs - (performance.now() - started)),
              error: () => timeoutError(timeoutMs),
            },
      abortError,
    });
  } catch (error) {
    if (!(error instanceof WorkersUnavailableError)) throw error;
    options.onWarning?.({
      code: 'WORKERS_UNAVAILABLE',
      message: 'Workers could not start in this environment; the run continued on this thread.',
    });
    pool = Promise.resolve(undefined);
    return execute(recipe, {
      ...options,
      inputs: { ...options.inputs, ...inputs },
      moreImages,
      names,
    });
  }
}
