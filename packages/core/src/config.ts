/**
 * Global configuration (`configure`) with validated defaults.
 */
import * as z from 'zod/mini';

import type { BastionConfig, WasmAsset } from './api/config.ts';
import { PdfBastionError } from './errors.ts';
import { explain, problemText } from './recipe/explain.ts';

/** Fully resolved configuration used at run time. @internal */
export interface ResolvedConfig {
  readonly workers: {
    readonly enabled: boolean;
    readonly max: number;
    readonly idleTimeoutMs: number;
  };
  readonly wasm: {
    readonly baseUrl: string | URL | undefined;
    readonly resolve:
      | ((asset: WasmAsset) => string | URL | Uint8Array | Promise<string | URL | Uint8Array>)
      | undefined;
  };
  readonly limits: {
    readonly maxPages: number;
    readonly maxInputBytes: number;
    readonly timeoutMs: number | undefined;
  };
}

function defaultWorkerCount(): number {
  const cores = (globalThis as { navigator?: { hardwareConcurrency?: number } }).navigator
    ?.hardwareConcurrency;
  return Math.max(1, Math.min((cores ?? 2) - 1, 4));
}

const DEFAULTS: ResolvedConfig = {
  workers: { enabled: true, max: defaultWorkerCount(), idleTimeoutMs: 30_000 },
  wasm: { baseUrl: undefined, resolve: undefined },
  limits: { maxPages: 5_000, maxInputBytes: 500 * 1024 * 1024, timeoutMs: undefined },
};

const positiveInt = z.int().check(z.minimum(1));

const configSchema = z.strictObject({
  workers: z.optional(
    z.strictObject({
      enabled: z.optional(z.boolean()),
      max: z.optional(positiveInt),
      idleTimeoutMs: z.optional(z.int().check(z.minimum(0))),
    }),
  ),
  wasm: z.optional(
    z.strictObject({
      baseUrl: z.optional(z.union([z.string(), z.instanceof(URL)])),
      resolve: z.optional(
        z.custom<NonNullable<ResolvedConfig['wasm']['resolve']>>((v) => typeof v === 'function'),
      ),
    }),
  ),
  limits: z.optional(
    z.strictObject({
      maxPages: z.optional(positiveInt),
      maxInputBytes: z.optional(positiveInt),
      timeoutMs: z.optional(positiveInt),
    }),
  ),
});

let current: ResolvedConfig = DEFAULTS;

/**
 * Merge `config` into the global configuration. A setting given as `undefined` goes back to its
 * default: `configure({ limits: { timeoutMs: undefined } })` removes a timeout. Unknown keys or
 * invalid values throw `INVALID_ARGUMENT`; nothing is changed in that case.
 *
 * @public
 */
export function configure(config: BastionConfig): void {
  const parsed = configSchema.safeParse(config);
  if (!parsed.success) {
    const issues = explain(parsed.error, config);
    throw new PdfBastionError('INVALID_ARGUMENT', `Invalid configuration: ${problemText(issues)}`, {
      details: { issues },
    });
  }
  const c = parsed.data;
  current = {
    workers: merged(current.workers, DEFAULTS.workers, c.workers),
    wasm: merged(current.wasm, DEFAULTS.wasm, c.wasm),
    limits: merged(current.limits, DEFAULTS.limits, c.limits),
  };
}

/** @internal */
export function getConfig(): ResolvedConfig {
  return current;
}

/** Restore the defaults (tests). @internal */
export function resetConfig(): void {
  current = DEFAULTS;
}

/** The settings given replace the current ones; `undefined` gives the default back. */
function merged<T extends object>(
  now: T,
  defaults: T,
  given: { readonly [K in keyof T]?: T[K] | undefined } | undefined,
): T {
  const out = { ...now };
  for (const key of Object.keys(given ?? {}) as (keyof T)[]) {
    out[key] = given?.[key] ?? defaults[key];
  }
  return out;
}
