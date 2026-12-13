/** Messages between the calling thread and this package's workers. */
import type { SerializedError, WasmSettings } from '@pdfbastion/core/internal/worker';

import type { PageText, ReadOptions } from './page-reader.ts';

/** @internal */
export type ToReader =
  | {
      readonly type: 'open';
      readonly pdf: Uint8Array;
      readonly language: Uint8Array;
      readonly options: ReadOptions;
      readonly wasm: WasmSettings;
    }
  | { readonly type: 'read'; readonly index: number }
  /** Answer to a `wasm` message: the file's bytes or absolute URL. */
  | {
      readonly type: 'wasm';
      readonly asset: string;
      readonly bytes?: Uint8Array;
      readonly url?: string;
      readonly error?: SerializedError;
    };

/** @internal */
export type FromReader =
  | { readonly type: 'ready' }
  /** The document is open: send the pages to read. */
  | { readonly type: 'opened' }
  | { readonly type: 'page'; readonly page: PageText }
  /** Locate a WASM file with the calling thread's `wasm.resolve`. */
  | { readonly type: 'wasm'; readonly asset: string }
  | { readonly type: 'error'; readonly error: SerializedError };
