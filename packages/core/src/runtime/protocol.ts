/**
 * Messages between the calling thread and a pool worker. Everything is structured-cloneable;
 * byte buffers are transferred, not copied, where possible.
 */
import type { Progress } from '../api/pipeline.ts';
import type { Recipe } from '../api/recipe.ts';
import type { PdfBastionWarning } from '../api/results.ts';
import type { RecipeResult } from '../api/run.ts';
import type { DocumentAnswer, DocumentRequest } from './document-session.ts';
import { ERROR_CODES, isPdfBastionError, PdfBastionError, type ErrorCode } from '../errors.ts';

/** @internal */
export interface RunMessage {
  readonly type: 'run';
  readonly id: number;
  readonly recipe: Recipe;
  readonly inputs: Readonly<Record<string, Uint8Array>>;
  /** Images after the first one, for the image inputs that hold several. */
  readonly moreImages: Readonly<Record<string, readonly Uint8Array[]>>;
  /** File names (without extension) of the inputs, when known. */
  readonly names: Readonly<Record<string, string>>;
  readonly secrets: Readonly<Record<string, string>>;
  readonly limits: { readonly maxPages: number; readonly maxInputBytes: number };
  readonly wasm: WasmSettings;
  readonly progress: boolean;
  readonly warnings: boolean;
}

/**
 * The calling thread's `wasm` configuration, as a worker can receive it: `resolve` is a function,
 * so the worker asks for each asset with a `wasm` message instead.
 *
 * @internal
 */
export interface WasmSettings {
  /** Absolute URL. */
  readonly baseUrl?: string;
  readonly resolve: boolean;
}

/** Answer to a worker's `wasm` request: the asset's bytes or absolute URL. @internal */
export interface WasmReply {
  readonly type: 'wasm';
  readonly id: number;
  readonly asset: string;
  readonly bytes?: Uint8Array;
  readonly url?: string;
  readonly error?: SerializedError;
}

/** Open a document in a dedicated worker (`openDocument()`), which then holds only it. @internal */
export interface OpenMessage {
  readonly type: 'open';
  readonly id: number;
  readonly bytes: Uint8Array;
  readonly password: string | undefined;
  readonly limits: RunMessage['limits'];
  readonly wasm: WasmSettings;
}

/** A call on the document a worker holds. @internal */
export interface CallMessage {
  readonly type: 'call';
  readonly id: number;
  readonly request: DocumentRequest;
}

/** @internal */
export type ToWorkerMessage = RunMessage | WasmReply | OpenMessage | CallMessage;

/** @internal */
export interface SerializedError {
  readonly code: string;
  readonly message: string;
  readonly details: Readonly<Record<string, unknown>>;
}

/** @internal */
export type WorkerMessage =
  | { readonly type: 'ready' }
  | { readonly type: 'progress'; readonly id: number; readonly progress: Progress }
  | { readonly type: 'warning'; readonly id: number; readonly warning: PdfBastionWarning }
  | { readonly type: 'wasm'; readonly id: number; readonly asset: string }
  | { readonly type: 'result'; readonly id: number; readonly result: RecipeResult }
  | { readonly type: 'opened'; readonly id: number; readonly pageCount: number }
  | { readonly type: 'value'; readonly id: number; readonly value: DocumentAnswer }
  | { readonly type: 'error'; readonly id: number; readonly error: SerializedError };

/** @internal */
export function serializeError(error: unknown): SerializedError {
  if (isPdfBastionError(error)) {
    let details: Readonly<Record<string, unknown>>;
    try {
      details = structuredClone(error.details);
    } catch {
      details = {}; // details are machine-readable extras; never fail a run over them
    }
    return { code: error.code, message: error.message, details };
  }
  return {
    code: 'INTERNAL',
    message:
      error instanceof Error ? `Unexpected failure: ${error.message}` : 'Unexpected failure.',
    details: {},
  };
}

/** @internal */
export function deserializeError(error: SerializedError): PdfBastionError {
  const code: ErrorCode = (ERROR_CODES as readonly string[]).includes(error.code)
    ? (error.code as ErrorCode)
    : 'INTERNAL';
  return new PdfBastionError(code, error.message, { details: error.details });
}

/**
 * Buffers that can be transferred: whole, non-shared `ArrayBuffer`s only (a view on part of a
 * buffer, e.g. Node's pooled small buffers, is copied instead).
 *
 * @internal
 */
export function transferable(views: readonly Uint8Array[]): ArrayBuffer[] {
  const out = new Set<ArrayBuffer>();
  for (const view of views) {
    const buffer = view.buffer;
    if (
      buffer instanceof ArrayBuffer &&
      view.byteOffset === 0 &&
      view.byteLength === buffer.byteLength
    ) {
      out.add(buffer);
    }
  }
  return [...out];
}

/** Byte arrays of a document answer, to transfer. @internal */
export function answerBytes(value: DocumentAnswer): Uint8Array[] {
  return typeof value === 'object' && 'bytes' in value && value.bytes instanceof Uint8Array
    ? [value.bytes]
    : [];
}

/** Byte arrays of a result. @internal */
export function resultBytes(result: RecipeResult): Uint8Array[] {
  switch (result.kind) {
    case 'pdf':
      return [result.bytes];
    case 'pdfs':
    case 'imageFiles':
      return result.files.map((f) => f.bytes);
    case 'images':
      return result.images.map((i) => i.bytes);
    case 'text':
    case 'tables':
    case 'info':
      return [];
  }
}
