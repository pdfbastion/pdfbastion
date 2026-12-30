/**
 * Plugins: core declares every operation; a plugin brings the
 * implementations (and the engines they need). `@pdfbastion/core` registers its own operations;
 * the all-in-one `pdfbastion` package registers every official plugin.
 *
 * `use()` and the official plugins are stable. The authoring contract below is `@beta` and stays
 * outside the semver promise: it hands over the document objects of pdf-lib and PDFium, which
 * change on their own schedule, so it may change in any minor version, after 1.0 too.
 */
import type { WarningCode } from '../warnings.ts';
import type { OpName } from './operations.ts';
import type { InputRef } from './recipe.ts';

/** Engines an operation can run on. @public */
export type EngineId = 'pdfium' | 'pdf-lib';

/** @beta */
export interface EngineOpenOptions {
  readonly password?: string;
  /** The document will be saved as an incremental update of these bytes. */
  readonly incremental?: boolean;
}

/** @beta */
export interface EngineSaveOptions {
  /** No generated dates or ids: the same input and steps give the same bytes. */
  readonly deterministic: boolean;
  /** Keep document JavaScript; stripped otherwise. */
  readonly keepJavaScript: boolean;
  /** Called when the save removed JavaScript. */
  readonly onJavaScriptRemoved?: () => void;
  /** Append an incremental update (the document was opened with `incremental`). */
  readonly incremental: boolean;
  /** First page first, with hint tables. Only asked of the pdf-lib engine, never with `incremental`. */
  readonly linearize?: boolean;
}

/**
 * One PDF engine. `D` is the engine's document handle.
 *
 * @beta
 */
export interface EngineAdapter<D = unknown> {
  readonly id: EngineId;
  /** Throws `PASSWORD_REQUIRED`, `WRONG_PASSWORD` or `CORRUPT_FILE`. */
  open(bytes: Uint8Array, options: EngineOpenOptions): Promise<D>;
  save(doc: D, options: EngineSaveOptions): Promise<Uint8Array>;
  pageCount(doc: D): number;
  /** Whether the document was encrypted when opened. */
  wasEncrypted(doc: D): boolean;
  close(doc: D): void | Promise<void>;
  /** A new empty document, for operations that start a pipeline (`fromImages`). */
  create?(): Promise<D>;
}

/** Context given to an operation implementation. @beta */
export interface OperationContext<D = unknown> {
  readonly engine: EngineAdapter<D>;
  /** The current document. */
  readonly doc: D;
  /** File name (without extension) of the main input when known. */
  readonly name: string | undefined;
  /** Open another recipe input with this engine (passwords resolved). Closed after the run. */
  openInput(ref: InputRef): Promise<D>;
  /** File name (without extension) of an input when known. */
  inputName(ref: InputRef): string | undefined;
  /**
   * Bytes of a recipe input (images, fonts, attachments). Of an image file with several pages, the
   * first one, with an `IMAGE_PAGES_IGNORED` warning.
   */
  readInput(ref: InputRef): Promise<Uint8Array>;
  /** The images of an image input, in order: several for a file with pages, such as TIFF. */
  readImages(ref: InputRef): Promise<readonly Uint8Array[]>;
  readonly signal: AbortSignal;
  readonly warn: (code: WarningCode, message: string, page?: number) => void;
  /** Report how much of a long step is done, from 0 to 1. */
  readonly progress: (done: number) => void;
}

/** A named output document produced by a multi-output operation (`split`). @beta */
export interface OperationOutput<D = unknown> {
  readonly name: string;
  readonly doc: D;
}

/** @beta */
export interface OperationImplementation<D = unknown> {
  /** Mutates `ctx.doc`, or returns several documents (only allowed as the last step). */
  run(ctx: OperationContext<D>, args: unknown): Promise<void | readonly OperationOutput<D>[]>;
}

/** @beta */
export interface OperationDefinition {
  readonly op: OpName;
  readonly engine: EngineId;
  /** Validate and normalize the recipe arguments; throw on invalid input. */
  readonly parse: (args: unknown) => unknown;
  /** Loaded lazily, the first time the operation runs. */
  readonly load: () => Promise<OperationImplementation>;
  /**
   * A second phase on another engine, run right after `load`'s implementation with the same
   * arguments: the executor hands the document over to `engine` in between. For operations that
   * need both engines, such as `redact` (page content on PDFium, form fields and XMP on pdf-lib).
   * Not allowed for multi-output operations.
   */
  readonly finish?: {
    readonly engine: EngineId;
    readonly load: () => Promise<OperationImplementation>;
  };
}

/** Given to an image converter. @beta */
export interface ImageConverterContext {
  readonly signal: AbortSignal;
  readonly warn: (code: WarningCode, message: string) => void;
}

/** Reads a picture format that core does not, for every operation that takes images. @beta */
export interface ImageConverter {
  /** Name of the format, for messages: `HEIC`. */
  readonly format: string;
  /** Whether these bytes, those of a whole file, are in this format. */
  readonly accepts: (bytes: Uint8Array) => boolean;
  /**
   * Loaded the first time a file is in this format. Gives a JPEG or PNG file for each one, in the
   * same order, or the list of those of its pages.
   */
  readonly load: () => Promise<
    (
      images: readonly Uint8Array[],
      context: ImageConverterContext,
    ) => Promise<readonly (Uint8Array | readonly Uint8Array[])[]>
  >;
}

/** @beta */
export interface PdfBastionPlugin {
  /** npm package name, e.g. `@pdfbastion/secure`. */
  readonly name: string;
  readonly version: string;
  readonly operations: readonly OperationDefinition[];
  /** Engines this plugin provides, loaded lazily. */
  readonly engines?: Readonly<Partial<Record<EngineId, () => Promise<EngineAdapter>>>>;
  /** Picture formats this plugin reads. */
  readonly images?: readonly ImageConverter[];
}

/** `use(...plugins)`: register plugins. Registering the same plugin twice is a no-op. @public */
export type UseFunction = (...plugins: readonly PdfBastionPlugin[]) => void;
