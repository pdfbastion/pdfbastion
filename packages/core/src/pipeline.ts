/**
 * The fluent pipeline: an immutable list of steps, compiled to a recipe and executed by a
 * terminal method.
 */
import type { BinaryInput, ImageInput, OpenOptions, PdfInput, PdfSource } from './api/inputs.ts';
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
} from './api/operations.ts';
import type { PageNumber, PageSelection } from './api/pages.ts';
import type {
  ExtractImagesOptions,
  PdfPipeline,
  RunOptions,
  SaveAllOptions,
  SaveOptions,
  SplitPipeline,
  ToImagesOptions,
  ToMarkdownOptions,
  ToTablesOptions,
  ToTextOptions,
} from './api/pipeline.ts';
import type { JsonValue, Recipe, RecipeOutput, RecipeV1, ToRecipeOptions } from './api/recipe.ts';
import type { DocumentInfo, OutputFile, RenderedPage, Table, TextRun } from './api/results.ts';
import type { RecipeResult, RunRecipeOptions } from './api/run.ts';
import { PdfBastionError } from './errors.ts';
import { compile, type LiveStep } from './recipe/compile.ts';
import { checkOptions, RUN_OPTIONS } from './recipe/explain.ts';
import { isBinaryInput } from './runtime/read-input.ts';
import { run } from './runtime/run.ts';

/** Functions that start a pipeline: `op()` cannot add them to one. */
const SOURCE_NAMES: ReadonlySet<string> = new Set([
  'fromImages',
  'fromText',
  'fromMarkdown',
  'fromSVG',
]);

/** The PDF given to `pdf()`; `undefined` for those started by `fromImages()`… */
type Main = { readonly input: PdfInput; readonly options: OpenOptions } | undefined;

function runOptions(options: RunOptions | undefined): RunOptions {
  const out: { -readonly [K in keyof RunOptions]: RunOptions[K] } = {};
  if (options?.signal) out.signal = options.signal;
  if (options?.onProgress) out.onProgress = options.onProgress;
  if (options?.onWarning) out.onWarning = options.onWarning;
  return out;
}

function outputOptions(
  method: string,
  options: object | undefined,
  keys: readonly string[],
): { readonly [key: string]: JsonValue } | undefined {
  checkOptions(method, options, [...keys, ...RUN_OPTIONS]);
  if (!options) return undefined;
  const out: Record<string, JsonValue> = {};
  for (const key of keys) {
    const value = (options as Record<string, unknown>)[key];
    if (value !== undefined) out[key] = value as JsonValue;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function withOptions<K extends 'pdf' | 'pdfs' | 'images' | 'text' | 'tables' | 'imageFiles'>(
  kind: K,
  options: { readonly [key: string]: JsonValue } | undefined,
): RecipeOutput {
  return options ? { kind, options } : { kind };
}

class Pipeline implements PdfPipeline {
  readonly #main: Main;
  readonly #steps: readonly LiveStep[];

  constructor(main: Main, steps: readonly LiveStep[]) {
    this.#main = main;
    this.#steps = steps;
  }

  #with<K extends OpName>(op: K, args: unknown): Pipeline {
    return new Pipeline(this.#main, [...this.#steps, { op, args }]);
  }

  async #run(output: RecipeOutput, options: RunOptions | undefined): Promise<RecipeResult> {
    const { recipe, files, secrets } = compile(this.#main, this.#steps, output, false);
    return run(recipe, { ...runOptions(options), inputs: files, secrets });
  }

  /** @internal */
  compileFor(output: RecipeOutput, includeSecrets: boolean): Recipe {
    return compile(this.#main, this.#steps, output, includeSecrets).recipe;
  }

  /** @internal */
  runFor(output: RecipeOutput, options: RunOptions | undefined): Promise<RecipeResult> {
    return this.#run(output, options);
  }

  merge(inputs: readonly PdfSource[], options?: MergeOptions): PdfPipeline {
    return this.#with('merge', { ...options, inputs });
  }
  split(options: SplitOptions & SplitNaming): SplitPipeline {
    return new Split(this.#with('split', options));
  }
  extractPages(pages: PageSelection): PdfPipeline {
    return this.#with('extractPages', { pages });
  }
  removePages(pages: PageSelection): PdfPipeline {
    return this.#with('removePages', { pages });
  }
  removeBlankPages(options: RemoveBlankPagesOptions = {}): PdfPipeline {
    return this.#with('removeBlankPages', options);
  }
  reorder(order: readonly PageNumber[]): PdfPipeline {
    return this.#with('reorder', { order });
  }
  rotate(options: RotateOptions): PdfPipeline {
    return this.#with('rotate', options);
  }
  duplicate(options: DuplicateOptions): PdfPipeline {
    return this.#with('duplicate', options);
  }
  insertBlank(options?: InsertBlankOptions): PdfPipeline {
    return this.#with('insertBlank', options ?? {});
  }
  nUp(options: NUpOptions): PdfPipeline {
    return this.#with('nUp', options);
  }
  booklet(options?: BookletOptions): PdfPipeline {
    return this.#with('booklet', options ?? {});
  }
  crop(options: CropOptions): PdfPipeline {
    return this.#with('crop', options);
  }
  resize(options: ResizeOptions): PdfPipeline {
    return this.#with('resize', options);
  }
  setMetadata(patch: MetadataPatch): PdfPipeline {
    return this.#with('setMetadata', patch);
  }
  repair(): PdfPipeline {
    return this.#with('repair', {});
  }
  addText(options: AddTextOptions): PdfPipeline {
    return this.#with('addText', options);
  }
  addImage(options: AddImageOptions): PdfPipeline {
    return this.#with('addImage', options);
  }
  addShape(options: AddShapeOptions): PdfPipeline {
    return this.#with('addShape', options);
  }
  watermark(options: WatermarkOptions): PdfPipeline {
    return this.#with('watermark', options);
  }
  pageNumbers(options?: PageNumbersOptions): PdfPipeline {
    return this.#with('pageNumbers', options ?? {});
  }
  bates(options?: BatesOptions): PdfPipeline {
    return this.#with('bates', options ?? {});
  }
  headerFooter(options: HeaderFooterOptions): PdfPipeline {
    return this.#with('headerFooter', options);
  }
  addLink(options: AddLinkOptions): PdfPipeline {
    return this.#with('addLink', options);
  }
  setBookmarks(bookmarks: readonly BookmarkInput[]): PdfPipeline {
    return this.#with('setBookmarks', { bookmarks });
  }
  setLayers(options: SetLayersOptions): PdfPipeline {
    return this.#with('setLayers', options);
  }
  setPageLabels(ranges: readonly PageLabelRange[]): PdfPipeline {
    return this.#with('setPageLabels', { ranges });
  }
  addAttachment(attachment: AttachmentInput): PdfPipeline {
    return this.#with('addAttachment', attachment);
  }
  removeAttachments(names?: readonly string[]): PdfPipeline {
    return this.#with('removeAttachments', names === undefined ? {} : { names });
  }
  addAnnotations(annotations: readonly AnnotationInput[]): PdfPipeline {
    return this.#with('addAnnotations', { annotations });
  }
  removeAnnotations(filter?: AnnotationFilter): PdfPipeline {
    return this.#with('removeAnnotations', filter ?? {});
  }
  flattenAnnotations(options?: { readonly pages?: PageSelection }): PdfPipeline {
    return this.#with('flattenAnnotations', options ?? {});
  }
  importXfdf(options: ImportXfdfOptions): PdfPipeline {
    return this.#with('importXfdf', options);
  }
  addFormFields(fields: readonly FormFieldInput[]): PdfPipeline {
    return this.#with('addFormFields', { fields });
  }
  fillForm(values: FormValuesInput, options?: FillFormOptions): PdfPipeline {
    return this.#with('fillForm', { ...options, values });
  }
  flattenForm(): PdfPipeline {
    return this.#with('flattenForm', {});
  }
  signVisual(options: SignVisualOptions): PdfPipeline {
    return this.#with('signVisual', options);
  }
  protect(options: ProtectOptions): PdfPipeline {
    return this.#with('protect', options);
  }
  unlock(): PdfPipeline {
    return this.#with('unlock', {});
  }
  redact(options: RedactOptions): PdfPipeline {
    return this.#with('redact', options);
  }
  sanitize(options?: SanitizeOptions): PdfPipeline {
    return this.#with('sanitize', options ?? {});
  }
  compress(options?: CompressOptions): PdfPipeline {
    return this.#with('compress', options ?? {});
  }
  grayscale(): PdfPipeline {
    return this.#with('grayscale', {});
  }
  ocr(options: OcrOptions): PdfPipeline {
    return this.#with('ocr', options);
  }
  op<K extends OpName>(name: K, args: OperationArgs[K]): PdfPipeline {
    if (typeof name !== 'string' || (name as string) === '') {
      throw new PdfBastionError('INVALID_ARGUMENT', 'op() needs an operation name.');
    }
    if (name === 'split' || SOURCE_NAMES.has(name)) {
      throw new PdfBastionError('INVALID_ARGUMENT', `op() cannot run "${name}": use ${name}().`);
    }
    return this.#with(name, args);
  }

  toRecipe(options?: ToRecipeOptions): Recipe {
    return this.compileFor({ kind: 'pdf' }, options?.includeSecrets === true);
  }

  async save(options?: SaveOptions): Promise<Uint8Array<ArrayBuffer>> {
    const output = withOptions(
      'pdf',
      outputOptions('save()', options, [
        'incremental',
        'deterministic',
        'linearize',
        'keepJavaScript',
      ]),
    );
    const result = await this.#run(output, options);
    if (result.kind !== 'pdf') throw new PdfBastionError('INTERNAL', 'Unexpected result kind.');
    return result.bytes;
  }

  async toImages(options?: ToImagesOptions): Promise<RenderedPage[]> {
    const output = withOptions(
      'images',
      outputOptions('toImages()', options, ['pages', 'format', 'dpi', 'quality', 'background']),
    );
    const result = await this.#run(output, options);
    if (result.kind !== 'images') throw new PdfBastionError('INTERNAL', 'Unexpected result kind.');
    return [...result.images];
  }

  toText(options?: ToTextOptions & { readonly withPositions?: false }): Promise<string>;
  toText(options: ToTextOptions & { readonly withPositions: true }): Promise<TextRun[]>;
  async toText(
    options?: ToTextOptions & { readonly withPositions?: boolean },
  ): Promise<string | TextRun[]> {
    const output = withOptions(
      'text',
      outputOptions('toText()', options, ['pages', 'withPositions']),
    );
    const result = await this.#run(output, options);
    if (result.kind !== 'text') throw new PdfBastionError('INTERNAL', 'Unexpected result kind.');
    return typeof result.text === 'string' ? result.text : [...result.text];
  }

  async toMarkdown(options?: ToMarkdownOptions): Promise<string> {
    const own = outputOptions('toMarkdown()', options, ['pages']);
    const result = await this.#run(
      { kind: 'text', options: { ...own, format: 'markdown' } },
      options,
    );
    if (result.kind !== 'text' || typeof result.text !== 'string') {
      throw new PdfBastionError('INTERNAL', 'Unexpected result kind.');
    }
    return result.text;
  }

  async toTables(options?: ToTablesOptions): Promise<Table[]> {
    const output = withOptions('tables', outputOptions('toTables()', options, ['pages']));
    const result = await this.#run(output, options);
    if (result.kind !== 'tables') throw new PdfBastionError('INTERNAL', 'Unexpected result kind.');
    return [...result.tables];
  }

  async extractImages(options?: ExtractImagesOptions): Promise<OutputFile[]> {
    const output = withOptions(
      'imageFiles',
      outputOptions('extractImages()', options, ['pages', 'minSize']),
    );
    const result = await this.#run(output, options);
    if (result.kind !== 'imageFiles') {
      throw new PdfBastionError('INTERNAL', 'Unexpected result kind.');
    }
    return [...result.files];
  }

  async info(options?: RunOptions): Promise<DocumentInfo> {
    checkOptions('info()', options, RUN_OPTIONS);
    const result = await this.#run({ kind: 'info' }, options);
    if (result.kind !== 'info') throw new PdfBastionError('INTERNAL', 'Unexpected result kind.');
    return result.info;
  }
}

class Split implements SplitPipeline {
  readonly #pipeline: Pipeline;

  constructor(pipeline: Pipeline) {
    this.#pipeline = pipeline;
  }

  async saveAll(options?: SaveAllOptions): Promise<OutputFile[]> {
    const output = withOptions(
      'pdfs',
      outputOptions('saveAll()', options, ['deterministic', 'linearize', 'keepJavaScript']),
    );
    const result = await this.#pipeline.runFor(output, options);
    if (result.kind !== 'pdfs') throw new PdfBastionError('INTERNAL', 'Unexpected result kind.');
    return [...result.files];
  }

  toRecipe(options?: ToRecipeOptions): Recipe {
    return this.#pipeline.compileFor({ kind: 'pdfs' }, options?.includeSecrets === true);
  }
}

/**
 * Start a pipeline from a PDF. Nothing is read until a terminal method (`save`, `saveAll`,
 * `info`…) runs.
 *
 * @public
 */
export function pdf(input: PdfInput, options: OpenOptions = {}): PdfPipeline {
  return new Pipeline({ input, options }, []);
}

/**
 * Start a pipeline from images (JPEG, PNG, WebP), one page each. Nothing is read until a
 * terminal method runs.
 *
 * @public
 */
export function fromImages(
  images: readonly ImageInput[],
  options: FromImagesOptions = {},
): PdfPipeline {
  if (!Array.isArray(images) || images.length === 0) {
    throw new PdfBastionError('INVALID_ARGUMENT', 'fromImages() needs at least one image.');
  }
  return new Pipeline(undefined, [{ op: 'fromImages', args: { ...options, images } }]);
}

/** A source as an input: the text itself becomes a file, so that recipes never hold it. */
function textInput(name: string, source: TextSource): BinaryInput {
  if (isBinaryInput(source)) return source;
  // JavaScript callers may pass anything.
  const text = (source as Partial<{ text: unknown }> | null | undefined)?.text;
  if (typeof text !== 'string') {
    throw new PdfBastionError('INVALID_ARGUMENT', `${name}() needs a file, or { text }.`);
  }
  checkOptions(`${name}(), the source`, source, ['text']);
  return new TextEncoder().encode(text);
}

/**
 * Start a pipeline from a plain text. Lines are kept, and wrapped when they are too long; a form
 * feed (`\f`) starts a page. Nothing is read until a terminal method runs.
 *
 * @example
 * ```ts
 * const letter = await fromText({ text: 'Dear Ann,' }).save();
 * ```
 *
 * @public
 */
export function fromText(source: TextSource, options: FromTextOptions = {}): PdfPipeline {
  const args = { ...options, source: textInput('fromText', source) };
  return new Pipeline(undefined, [{ op: 'fromText', args }]);
}

/**
 * Start a pipeline from a Markdown text: CommonMark, with tables, strikethrough and task lists.
 * HTML is left out, and nothing is downloaded: give the images in `images`. Nothing is read until
 * a terminal method runs.
 *
 * @example
 * ```ts
 * const report = await fromMarkdown(file).pageNumbers().save();
 * ```
 *
 * @public
 */
export function fromMarkdown(source: TextSource, options: FromMarkdownOptions = {}): PdfPipeline {
  const args = { ...options, source: textInput('fromMarkdown', source) };
  return new Pipeline(undefined, [{ op: 'fromMarkdown', args }]);
}

/**
 * Start a pipeline from an SVG drawing: a page of its size, where paths stay paths and texts stay
 * texts. Nothing is downloaded: give the images in `images`. Filters and HTML are left out, with a
 * warning. Nothing is read until a terminal method runs.
 *
 * @example
 * ```ts
 * const poster = await fromSVG(file, { pageSize: 'A4', margin: 36 }).save();
 * ```
 *
 * @public
 */
export function fromSVG(source: TextSource, options: FromSVGOptions = {}): PdfPipeline {
  const args = { ...options, source: textInput('fromSVG', source) };
  return new Pipeline(undefined, [{ op: 'fromSVG', args }]);
}

/**
 * Validate then execute a recipe. Recipes made by older versions keep running.
 *
 * @public
 */
export async function runRecipe(
  recipe: Recipe | RecipeV1,
  options: RunRecipeOptions,
): Promise<RecipeResult> {
  checkOptions('runRecipe()', options, ['inputs', 'secrets', ...RUN_OPTIONS]);
  const inputs: unknown = (options as Partial<RunRecipeOptions> | undefined)?.inputs;
  if (typeof inputs !== 'object' || inputs === null) {
    throw new PdfBastionError(
      'INVALID_ARGUMENT',
      'runRecipe() needs "inputs": the file of each recipe input, by id.',
    );
  }
  return run(recipe, options);
}
