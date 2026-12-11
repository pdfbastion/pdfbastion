/**
 * Bytes of a PDF or image file, in any form the runtime already has.
 *
 * - `Uint8Array` / `ArrayBuffer`: raw bytes (an `ArrayBuffer` may be transferred to a worker).
 * - `Blob` (and `File`, which extends it): browser file pickers, drag and drop.
 * - `ReadableStream<Uint8Array>`: streamed input (read fully before processing in v1).
 * - `string`: **Node only**, a file system path. URLs are never fetched: the library makes no
 *   network requests (spec §4.1); fetch the bytes yourself and pass them in.
 *
 * @public
 */
export type BinaryInput = Uint8Array | ArrayBuffer | Blob | ReadableStream<Uint8Array> | string;

/** A PDF file. @public */
export type PdfInput = BinaryInput;

/** A raster image file (JPEG, PNG, WebP; HEIC through an optional plugin). @public */
export type ImageInput = BinaryInput;

/** A TrueType/OpenType font file to embed (subset on save). @public */
export type FontInput = BinaryInput;

/**
 * Options for opening an input document.
 *
 * @public
 */
export interface OpenOptions {
  /** User or owner password of an encrypted PDF. Never stored in recipes (see {@link SecretRef}). */
  readonly password?: string;
  /**
   * Stable id of this input inside the recipe (`toRecipe()`). Defaults to `input-1`,
   * `input-2`… in order of appearance.
   */
  readonly id?: string;
}

/**
 * An input with its open options, for multi-input operations such as `merge`.
 *
 * @public
 */
export interface NamedPdfInput extends OpenOptions {
  readonly input: PdfInput;
}

/** An input given directly or with its options. @public */
export type PdfSource = PdfInput | NamedPdfInput;
