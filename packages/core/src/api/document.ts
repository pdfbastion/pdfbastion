/**
 * Low-level document API (spec §5.3): inspect a PDF without building a pipeline, e.g. for a
 * viewer. A document holds engine memory until it is closed: use `await using` or `close()`.
 */
import type { Rect } from './geometry.ts';
import type { OpenOptions, PdfInput } from './inputs.ts';
import type { FormValues, PiiDetector } from './operations.ts';
import type { PageNumber, PageSelection } from './pages.ts';
import type { RunOptions, ToImagesOptions } from './pipeline.ts';
import type { DocumentInfo, OutputFile, PageInfo, RenderedPage, TextRun } from './results.ts';

/** @public */
export interface SearchHit {
  readonly page: PageNumber;
  readonly text: string;
  /** One box per line the match spans. */
  readonly boxes: readonly Rect[];
}

/** Personal data found by `findPersonalData()`. @public */
export interface PersonalDataHit extends SearchHit {
  readonly detector: PiiDetector;
}

/** @public */
export interface FormField {
  readonly name: string;
  readonly type: 'text' | 'checkbox' | 'radio' | 'dropdown' | 'listbox' | 'signature' | 'button';
  readonly value: string | boolean | readonly string[] | null;
  /** Allowed values for choice and radio fields. */
  readonly options?: readonly string[];
  readonly required: boolean;
  readonly readOnly: boolean;
  readonly page?: PageNumber;
  readonly rect?: Rect;
}

/** @public */
export interface Annotation {
  readonly id: string;
  readonly type: string;
  readonly page: PageNumber;
  readonly rect: Rect;
  readonly contents?: string;
  readonly author?: string;
}

/** @public */
export interface Bookmark {
  readonly title: string;
  readonly page: PageNumber | null;
  readonly children: readonly Bookmark[];
}

/** A layer ("optional content"): a part of the page content readers can show or hide. @public */
export interface Layer {
  /** As `setLayers` takes it, for layers that share a name. */
  readonly id: string;
  readonly name: string;
  /** Whether the layer shows when the file is opened. */
  readonly visible: boolean;
  /** Names of the groups and layers that hold it in the layer list, outermost first. */
  readonly path: readonly string[];
}

/** @public */
export interface PdfPage extends PageInfo {
  render(options?: Omit<ToImagesOptions, 'pages'>): Promise<RenderedPage>;
  text(options?: { readonly withPositions?: false } & RunOptions): Promise<string>;
  text(options: { readonly withPositions: true } & RunOptions): Promise<TextRun[]>;
}

/** @public */
export interface PdfDocument extends AsyncDisposable {
  readonly pageCount: number;
  info(): Promise<DocumentInfo>;
  /** Throws `PAGE_OUT_OF_RANGE`. */
  getPage(page: PageNumber): Promise<PdfPage>;
  search(
    query: string | RegExp,
    options?: { readonly pages?: PageSelection } & RunOptions,
  ): Promise<SearchHit[]>;
  /**
   * Personal data in the page text, with the same detectors as `redact({ detect })`; read-only,
   * e.g. to let a person choose what to redact. Text inside images is not seen (OCR first).
   */
  findPersonalData(
    detectors: readonly PiiDetector[],
    options?: { readonly pages?: PageSelection } & RunOptions,
  ): Promise<PersonalDataHit[]>;
  readonly form: {
    fields(): Promise<FormField[]>;
    values(): Promise<FormValues>;
  };
  readonly annotations: {
    list(page?: PageNumber): Promise<Annotation[]>;
  };
  readonly attachments: {
    list(): Promise<{ readonly name: string; readonly size: number }[]>;
    get(name: string): Promise<OutputFile>;
  };
  bookmarks(): Promise<Bookmark[]>;
  /** The layers, in the order readers list them; layers left out of that list come last. */
  layers(): Promise<Layer[]>;
  /**
   * The label of each page, as readers show it next to the page: `'i'`, `'ii'`, `'1'`, `'A-1'`.
   * Without labels in the document: `'1'`, `'2'`, `'3'`…
   */
  pageLabels(): Promise<string[]>;
  /** Frees engine memory. Idempotent. */
  close(): Promise<void>;
}

/** `openDocument(input, options?)`. @public */
export type OpenDocumentFunction = (input: PdfInput, options?: OpenOptions) => Promise<PdfDocument>;
