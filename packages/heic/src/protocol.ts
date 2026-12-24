/** Messages between the calling thread and this package's workers. */
import type { SerializedError, WasmSettings } from '@pdfbastion/core/internal/worker';

/** @internal */
export type ToConverter =
  | {
      readonly type: 'convert';
      readonly index: number;
      readonly bytes: Uint8Array;
      readonly wasm: WasmSettings;
    }
  /** Answer to a `wasm` message: the file's bytes or absolute URL. */
  | {
      readonly type: 'wasm';
      readonly asset: string;
      readonly bytes?: Uint8Array;
      readonly url?: string;
      readonly error?: SerializedError;
    };

/** @internal */
export type FromConverter =
  | { readonly type: 'ready' }
  | { readonly type: 'converted'; readonly index: number; readonly bytes: Uint8Array }
  /** Locate a WASM file with the calling thread's `wasm.resolve`. */
  | { readonly type: 'wasm'; readonly asset: string }
  | { readonly type: 'error'; readonly error: SerializedError };
