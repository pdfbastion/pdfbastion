/**
 * Global configuration (`configure`) with validated defaults.
 */
import * as z from 'zod/mini';

import type { BastionConfig, WasmAsset } from './api/config.ts';
import { PdfBastionError } from './errors.ts';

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
 * Merge `config` into the global configuration. Unknown keys or invalid values throw
 * `INVALID_ARGUMENT`; nothing is changed in that case.
 *
 * @public
 */
export function configure(config: BastionConfig): void {
  const parsed = configSchema.safeParse(config);
  if (!parsed.success) {
    throw new PdfBastionError(
      'INVALID_ARGUMENT',
      `Invalid configuration: ${z.prettifyError(parsed.error)}`,
      {
        details: {
          issues: parsed.error.issues.map((i) => ({
            path: i.path.map(String),
            message: i.message,
          })),
        },
      },
    );
  }
  const c = parsed.data;
  current = {
    workers: { ...current.workers, ...stripUndefined(c.workers) },
    wasm: { ...current.wasm, ...stripUndefined(c.wasm) },
    limits: { ...current.limits, ...stripUndefined(c.limits) },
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

function stripUndefined<T extends object>(
  value: T | undefined,
): { [K in keyof T]?: Exclude<T[K], undefined> } {
  if (!value) return {};
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as {
    [K in keyof T]?: Exclude<T[K], undefined>;
  };
}
