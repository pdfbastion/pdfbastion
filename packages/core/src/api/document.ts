/**
 * Low-level document API: inspect a PDF without building a pipeline, e.g. for a
 * viewer. A document holds engine memory until it is closed: use `await using` or `close()`.
 */
import type { Rect } from './geometry.ts';
import type { OpenOptions, PdfInput } from './inputs.ts';
import type { FormValues, PersonalDataType } from './operations.ts';
import type { PageNumber, PageSelection } from './pages.ts';
import type { ToImagesOptions } from './pipeline.ts';
import type { DocumentInfo, OutputFile, PageInfo, RenderedPage, TextRun } from './results.ts';

/** @public */
export interface SearchHit {
  readonly page: PageNumber;
  readonly text: string;
  /** One per line the match spans. */
  readonly areas: readonly Rect[];
}

/** Personal data found by `findPersonalData()`. @public */
export interface PersonalDataHit extends SearchHit {
  readonly detector: PersonalDataType;
}

/** One place where a form field is shown. @public */
export interface FormFieldWidget {
  readonly page: PageNumber;
  readonly area: Rect;
  /** For radio buttons: the option this button selects, one of the field's `options`. */
  readonly option?: string;
}

/** @public */
export interface FormField {
  readonly name: string;
  readonly type: 'text' | 'checkbox' | 'radio' | 'dropdown' | 'listbox' | 'signature' | 'button';
  /**
   * By type: a string for `text` (empty without a value), a boolean for `checkbox`, the chosen
   * option or `null` for `radio` and `dropdown`, the list of chosen options for `listbox` (empty
   * when there is none), and `null` for `signature` and `button`.
   */
  readonly value: string | boolean | readonly string[] | null;
  /** Allowed values for choice and radio fields. */
  readonly options?: readonly string[];
  readonly required: boolean;
  readonly readOnly: boolean;
  /** Page of the first widget. */
  readonly page?: PageNumber;
  /** Area of the first widget: for radio buttons, that of one button only. See `widgets`. */
  readonly area?: Rect;
  /** Every place the field is shown: one for each radio button, or for each copy of the field. */
  readonly widgets?: readonly FormFieldWidget[];
  /** For text fields: whether the text can have several lines. */
  readonly multiline?: boolean;
  /** For text fields: the most characters they take, when there is a limit. */
  readonly maxLength?: number;
}

/** @public */
export interface Annotation {
  readonly id: string;
  readonly type: string;
  readonly page: PageNumber;
  readonly area: Rect;
  readonly contents?: string;
  readonly author?: string;
}

/** @public */
export interface AttachmentInfo {
  readonly name: string;
  /** In bytes. */
  readonly size: number;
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

/** Options of the methods of an open document. @public */
export interface ReadOptions {
  /** Aborting rejects with `ABORTED`. The document stays open. */
  readonly signal?: AbortSignal;
}

/** @public */
export type RenderOptions = Omit<ToImagesOptions, 'pages' | 'onProgress' | 'onWarning'>;

/** @public */
export interface PdfPage extends PageInfo {
  render(options?: RenderOptions): Promise<RenderedPage>;
  text(options?: { readonly withPositions?: false } & ReadOptions): Promise<string>;
  text(options: { readonly withPositions: true } & ReadOptions): Promise<TextRun[]>;
}

/** @public */
export interface PdfDocument extends AsyncDisposable {
  readonly pageCount: number;
  info(options?: ReadOptions): Promise<DocumentInfo>;
  /** Throws `PAGE_OUT_OF_RANGE`. */
  getPage(page: PageNumber): Promise<PdfPage>;
  search(
    query: string | RegExp,
    options?: { readonly pages?: PageSelection } & ReadOptions,
  ): Promise<SearchHit[]>;
  /**
   * Personal data in the page text, with the same detectors as `redact({ detect })`; read-only,
   * e.g. to let a person choose what to redact. Text inside images is not seen (OCR first).
   */
  findPersonalData(
    detectors: readonly PersonalDataType[],
    options?: { readonly pages?: PageSelection } & ReadOptions,
  ): Promise<PersonalDataHit[]>;
  /**
   * The numbers of the blank pages, those `removeBlankPages()` would remove, e.g. to let a person
   * check them first.
   */
  blankPages(options?: { readonly pages?: PageSelection } & ReadOptions): Promise<PageNumber[]>;
  /** The fields of the form; none without a form. */
  formFields(options?: ReadOptions): Promise<FormField[]>;
  /**
   * The value of each field, as `fillForm` takes them. Radio buttons and dropdowns where nothing is
   * chosen are left out.
   */
  formValues(options?: ReadOptions): Promise<FormValues>;
  /** Comments, links and other annotations. Form fields are there too, with the type `widget`. */
  annotations(options?: { readonly pages?: PageSelection } & ReadOptions): Promise<Annotation[]>;
  /** The names and sizes of the attached files. */
  attachments(options?: ReadOptions): Promise<AttachmentInfo[]>;
  /** An attached file, by its name. Fails with `INVALID_ARGUMENT` when there is none. */
  attachment(name: string, options?: ReadOptions): Promise<OutputFile>;
  bookmarks(options?: ReadOptions): Promise<Bookmark[]>;
  /** The layers, in the order readers list them; layers left out of that list come last. */
  layers(options?: ReadOptions): Promise<Layer[]>;
  /**
   * The label of each page, as readers show it next to the page: `'i'`, `'ii'`, `'1'`, `'A-1'`.
   * Without labels in the document: `'1'`, `'2'`, `'3'`…
   */
  pageLabels(options?: ReadOptions): Promise<string[]>;
  /** Frees engine memory. Idempotent. */
  close(): Promise<void>;
}

/** `openDocument(input, options?)`. @public */
export type OpenDocumentFunction = (input: PdfInput, options?: OpenOptions) => Promise<PdfDocument>;
