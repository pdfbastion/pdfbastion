/**
 * Global configuration (spec §5.5). The library reads no environment variables.
 */

/** WASM file names shipped in core's `dist/wasm/`. A later version may add some. @public */
export type WasmAsset =
  | 'pdfium.wasm'
  | 'squoosh_png_bg.wasm'
  | 'mozjpeg_dec.wasm'
  | 'mozjpeg_enc.wasm'
  | 'webp_dec.wasm'
  | 'webp_enc.wasm'
  | 'webp_enc_simd.wasm'
  | (string & {});

/** @public */
export interface BastionConfig {
  readonly workers?: {
    /** Run steps in Web Workers / worker_threads. Default `true` (inline when unavailable). */
    readonly enabled?: boolean;
    /** Pool size. Default `min(hardwareConcurrency - 1, 4)`, at least 1. */
    readonly max?: number;
    /** Terminate idle workers after this delay. Default 30 000 ms. */
    readonly idleTimeoutMs?: number;
  };
  readonly wasm?: {
    /**
     * Where the browser loads WASM assets from (self-hosted copy of `dist/wasm/`).
     * Node resolves them from the installed package and ignores this.
     */
    readonly baseUrl?: string | URL;
    /** Full control: return the asset's URL or bytes (e.g. bundler-imported URLs). */
    readonly resolve?: (
      asset: WasmAsset,
    ) => string | URL | Uint8Array | Promise<string | URL | Uint8Array>;
  };
  readonly limits?: {
    /** Default 5 000. */
    readonly maxPages?: number;
    /** Per input. Default 500 MiB. */
    readonly maxInputBytes?: number;
    /** Abort a run after this delay. Default: none. */
    readonly timeoutMs?: number;
  };
}

/** `configure(config)`: merge into the global configuration. @public */
export type ConfigureFunction = (config: BastionConfig) => void;
