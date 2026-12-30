/**
 * The fluent pipeline.
 *
 * A pipeline is **immutable and lazy**: every operation returns a new pipeline that records one
 * more step, nothing is read or computed until a terminal method runs. A pipeline can therefore
 * be reused and branched safely. It is not thenable (awaiting it is a type error by design).
 */
import type { Color } from './geometry.ts';
import type { ImageInput, OpenOptions, PdfInput, PdfSource } from './inputs.ts';
import type {
  AddImageOptions,
  AddLinkOptions,
  AddShapeOptions,
  AddTextOptions,
  AnnotationFilter,
  AnnotationInput,
  AttachmentInput,
  BatesOptions,
  BookletOptions,
  BookmarkInput,
  CompressOptions,
  CropOptions,
  DuplicateOptions,
  FillFormOptions,
  FormFieldInput,
  FormValuesInput,
  FromImagesOptions,
  FromMarkdownOptions,
  FromSVGOptions,
  FromTextOptions,
  HeaderFooterOptions,
  ImportXfdfOptions,
  InsertBlankOptions,
  MergeOptions,
  MetadataPatch,
  NUpOptions,
  OcrOptions,
  OperationArgs,
  OpName,
  PageLabelRange,
  PageNumbersOptions,
  ProtectOptions,
  RedactOptions,
  RemoveBlankPagesOptions,
  ResizeOptions,
  RotateOptions,
  SanitizeOptions,
  SetLayersOptions,
  SignVisualOptions,
  SplitNaming,
  SplitOptions,
  TextSource,
  WatermarkOptions,
} from './operations.ts';
import type { PageNumber, PageSelection } from './pages.ts';
import type { Recipe, ToRecipeOptions } from './recipe.ts';
import type {
  DocumentInfo,
  ImageFormat,
  OutputFile,
  PdfBastionWarning,
  RenderedPage,
  Table,
  TextRun,
} from './results.ts';

/** @public */
export interface Progress {
  /** 0–100, monotonic. */
  readonly percent: number;
  /** Index of the running step (0-based), or `-1` while opening inputs / saving. */
  readonly step: number;
  readonly stepCount: number;
  readonly stage: 'load' | 'open' | 'run' | 'save';
  readonly op?: OpName;
}

/** Options shared by every terminal method. @public */
export interface RunOptions {
  /** Aborting rejects with `ABORTED` and frees the worker. */
  readonly signal?: AbortSignal;
  readonly onProgress?: (progress: Progress) => void;
  readonly onWarning?: (warning: PdfBastionWarning) => void;
}

/** @public */
export interface SaveOptions extends RunOptions {
  /**
   * Append changes as an incremental update instead of rewriting the file: what was digitally
   * signed stays intact. Readers may still refuse some changes made after signing, such as text
   * added to a page; filled fields, comments and more signatures are fine. Default `false`.
   */
  readonly incremental?: boolean;
  /** Fixed document ID and no generated dates, for byte-identical outputs. Default `false`. */
  readonly deterministic?: boolean;
  /**
   * Order the file so that a reader can show its first page before the rest is downloaded ("fast
   * web view"). The file is a little larger. Not possible with `incremental`. Default `false`.
   */
  readonly linearize?: boolean;
  /** Keep document JavaScript. Default `false`: it is stripped. */
  readonly keepJavaScript?: boolean;
}

/** The options of `save()`, except `incremental`: the parts of a split are new files. @public */
export type SaveAllOptions = Omit<SaveOptions, 'incremental'>;

/** @public */
export interface ToImagesOptions extends RunOptions {
  readonly pages?: PageSelection;
  /** Default `'png'`. */
  readonly format?: ImageFormat;
  /** Default 144. */
  readonly dpi?: number;
  /** JPEG/WebP quality 1–100. Default 85. */
  readonly quality?: number;
  /** Default `'#ffffff'`; `'transparent'` only for PNG and WebP. */
  readonly background?: Color | 'transparent';
}

/** @public */
export interface ToTextOptions extends RunOptions {
  readonly pages?: PageSelection;
}

/** @public */
export interface ToMarkdownOptions extends RunOptions {
  readonly pages?: PageSelection;
}

/** @public */
export interface ToTablesOptions extends RunOptions {
  readonly pages?: PageSelection;
}

/** @public */
export interface ExtractImagesOptions extends RunOptions {
  readonly pages?: PageSelection;
  /** Skip images smaller than this, in pixels (icons, bullets). Default 0. */
  readonly minSize?: number;
}

/** A pipeline whose next step produces several PDFs (after `split`). @public */
export interface SplitPipeline {
  /** Runs the pipeline and returns one file per part. */
  saveAll(options?: SaveAllOptions): Promise<OutputFile[]>;
  toRecipe(options?: ToRecipeOptions): Recipe;
}

/** @public */
export interface PdfPipeline {
  // pages
  merge(inputs: readonly PdfSource[], options?: MergeOptions): PdfPipeline;
  split(options: SplitOptions & SplitNaming): SplitPipeline;
  extractPages(pages: PageSelection): PdfPipeline;
  removePages(pages: PageSelection): PdfPipeline;
  /**
   * Remove the pages where nothing is seen, such as the empty backs of a scan. Dust and the shadow
   * of the edges of the sheet do not count. A page with text (even hidden), a comment, a link or a
   * form field is kept, and so is a page in doubt. `PdfDocument.blankPages()` lists them first.
   * Fails with `INVALID_INPUT` when every page is blank.
   */
  removeBlankPages(options?: RemoveBlankPagesOptions): PdfPipeline;
  reorder(order: readonly PageNumber[]): PdfPipeline;
  rotate(options: RotateOptions): PdfPipeline;
  duplicate(options: DuplicateOptions): PdfPipeline;
  insertBlank(options?: InsertBlankOptions): PdfPipeline;
  /**
   * Put several pages on each sheet, scaled to fit. Bookmarks point to the sheet holding their
   * page. Links, annotations and form fields are not kept (`ANNOTATIONS_NOT_KEPT` warning;
   * flatten them first to keep their appearance), nor are accessibility tags.
   */
  nUp(options: NUpOptions): PdfPipeline;
  /**
   * Order the pages two by two for printing a booklet: print on both sides, flipped on the short
   * edge, then fold the stack. Blank pages are added up to a multiple of 4. What is not kept is
   * the same as for `nUp`.
   */
  booklet(options?: BookletOptions): PdfPipeline;
  /**
   * Show only a part of each page. What is cut is hidden, not removed: it stays in the file, and
   * `toText()` still reads it. Use `redact()` to remove content for good.
   */
  crop(options: CropOptions): PdfPipeline;
  /** Change the size of pages, with their content, annotations, form fields and links. */
  resize(options: ResizeOptions): PdfPipeline;
  setMetadata(patch: MetadataPatch): PdfPipeline;
  repair(): PdfPipeline;
  // content
  addText(options: AddTextOptions): PdfPipeline;
  addImage(options: AddImageOptions): PdfPipeline;
  addShape(options: AddShapeOptions): PdfPipeline;
  watermark(options: WatermarkOptions): PdfPipeline;
  pageNumbers(options?: PageNumbersOptions): PdfPipeline;
  /**
   * Stamp consecutive Bates numbers. After `merge`, they run through all the documents; for
   * separate files, start each one after the last number of the previous one.
   */
  bates(options?: BatesOptions): PdfPipeline;
  headerFooter(options: HeaderFooterOptions): PdfPipeline;
  /** Make an area of a page clickable. Nothing is drawn: add text or a shape to show it. */
  addLink(options: AddLinkOptions): PdfPipeline;
  // structure
  setBookmarks(bookmarks: readonly BookmarkInput[]): PdfPipeline;
  /**
   * Choose the layers shown when the file is opened, rendered or printed. Hidden is not removed:
   * the content stays in the file and any reader can show it. `sanitize()` removes it.
   */
  setLayers(options: SetLayersOptions): PdfPipeline;
  /**
   * Set the page numbers readers show next to the pages (i, ii, 1, 2, A-1), replacing the ones of
   * the document. Pages before the first range are numbered from 1; an empty list removes the
   * labels. Nothing is drawn on the pages: `pageNumbers` does that.
   */
  setPageLabels(ranges: readonly PageLabelRange[]): PdfPipeline;
  addAttachment(attachment: AttachmentInput): PdfPipeline;
  removeAttachments(names?: readonly string[]): PdfPipeline;
  // annotate
  addAnnotations(annotations: readonly AnnotationInput[]): PdfPipeline;
  removeAnnotations(filter?: AnnotationFilter): PdfPipeline;
  /**
   * Draw each annotation's appearance into its page and remove the annotation. Form fields,
   * links and popups stay; hidden annotations are removed; an annotation without an appearance
   * is kept (`ANNOTATION_NOT_FLATTENED` warning).
   */
  flattenAnnotations(options?: { readonly pages?: PageSelection }): PdfPipeline;
  /**
   * Add the annotations of an XFDF file, the XML format PDF applications exchange comments in.
   * The library draws each one. What XFDF cannot carry between applications is left out, with an
   * `ANNOTATION_NOT_EXCHANGED` warning.
   */
  importXfdf(options: ImportXfdfOptions): PdfPipeline;
  // forms & sign
  /**
   * Add form fields to existing pages. Their values can be changed with `fillForm` or in any PDF
   * reader.
   */
  addFormFields(fields: readonly FormFieldInput[]): PdfPipeline;
  /** Set the value of fields, by name. `null` clears a field. */
  fillForm(values: FormValuesInput, options?: FillFormOptions): PdfPipeline;
  flattenForm(): PdfPipeline;
  signVisual(options: SignVisualOptions): PdfPipeline;
  // secure
  protect(options: ProtectOptions): PdfPipeline;
  /** Remove encryption. Needs the password given to `pdf(input, { password })`. */
  unlock(): PdfPipeline;
  redact(options: RedactOptions): PdfPipeline;
  sanitize(options?: SanitizeOptions): PdfPipeline;
  // optimize
  compress(options?: CompressOptions): PdfPipeline;
  /**
   * Turn every color into a gray level, to print without color ink or to make a file lighter.
   * Text stays text. A color that cannot be read stays, with a `COLORS_NOT_CONVERTED` warning.
   */
  grayscale(): PdfPipeline;

  // ocr
  /**
   * Make scanned pages searchable: read the words in the picture of each page, and write them over
   * it as invisible text. What the page shows does not change. Needs `use(ocrPlugin)` from
   * `@pdfbastion/ocr`.
   */
  ocr(options: OcrOptions): PdfPipeline;

  /** Generic step, for operations added by third-party plugins. */
  op<K extends OpName>(name: K, args: OperationArgs[K]): PdfPipeline;

  /** Serializable form of the steps recorded so far (output `pdf`). */
  toRecipe(options?: ToRecipeOptions): Recipe;

  // terminal methods
  save(options?: SaveOptions): Promise<Uint8Array<ArrayBuffer>>;
  toImages(options?: ToImagesOptions): Promise<RenderedPage[]>;
  toText(options?: ToTextOptions & { readonly withPositions?: false }): Promise<string>;
  toText(options: ToTextOptions & { readonly withPositions: true }): Promise<TextRun[]>;
  /**
   * The text as Markdown, with its titles, paragraphs, lists, tables, links, bold and italic. They
   * come from the tags of the document when it has some. Otherwise they are worked out from where
   * the text is on the page: check the result. Headers and page numbers repeated from page to page
   * are left out, and so are images. A scan has no text: read it first with `ocr()`.
   */
  toMarkdown(options?: ToMarkdownOptions): Promise<string>;
  /**
   * The tables, as the text of their cells: those that `toMarkdown()` writes, found in the same way.
   * Without tags, this is a guess: check the result. A table that goes on to the next page is given
   * once. `tableToCSV()` writes one for a spreadsheet.
   */
  toTables(options?: ToTablesOptions): Promise<Table[]>;
  extractImages(options?: ExtractImagesOptions): Promise<OutputFile[]>;
  info(options?: RunOptions): Promise<DocumentInfo>;

  /** Not thenable: `await pdf(x)` is a mistake, call a terminal method. */
  readonly then?: never;
}

/** `pdf(input, options?)`: start a pipeline from a PDF. @public */
export type PdfFunction = (input: PdfInput, options?: OpenOptions) => PdfPipeline;

/** `fromImages(images, options?)`: start a pipeline from images, one page each. @public */
export type FromImagesFunction = (
  images: readonly ImageInput[],
  options?: FromImagesOptions,
) => PdfPipeline;

/** `fromText(source, options?)`: start a pipeline from a plain text. @public */
export type FromTextFunction = (source: TextSource, options?: FromTextOptions) => PdfPipeline;

/** `fromSVG(source, options?)`: start a pipeline from an SVG drawing. @public */
export type FromSVGFunction = (source: TextSource, options?: FromSVGOptions) => PdfPipeline;

/** `fromMarkdown(source, options?)`: start a pipeline from a Markdown text. @public */
export type FromMarkdownFunction = (
  source: TextSource,
  options?: FromMarkdownOptions,
) => PdfPipeline;
