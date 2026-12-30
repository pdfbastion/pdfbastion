/**
 * Inline executor: validates a recipe, opens its inputs and runs each step on its engine.
 *
 * Every terminal method compiles its pipeline to a recipe and runs it here, so a pipeline and
 * its `toRecipe()` always behave the same.
 */
import * as z from 'zod/mini';

import type { BinaryInput } from '../api/inputs.ts';
import type { OpName } from '../api/operations.ts';
import type { Progress, RunOptions } from '../api/pipeline.ts';
import type {
  EngineAdapter,
  EngineId,
  OperationContext,
  OperationDefinition,
  OperationOutput,
} from '../api/plugin.ts';
import type { InputRef, JsonValue, Recipe, RecipeInput, RecipeV1 } from '../api/recipe.ts';
import type { DocumentInfo, OutputFile } from '../api/results.ts';
import type { RecipeResult } from '../api/run.ts';
import { getConfig } from '../config.ts';
import { isPdfBastionError, PdfBastionError } from '../errors.ts';
import type { RenderCapableAdapter } from '../engines/pdfium/adapter.ts';
import {
  colorSchema,
  type JsonPageSelection,
  pageSelectionSchema,
  parseRecipe,
} from '../recipe/schema.ts';
import { explain, problemText } from '../recipe/explain.ts';
import { exact } from './bytes.ts';
import { convertImages } from './convert-images.ts';
import { readInput } from './read-input.ts';
import {
  CURRENT_ENGINE_OPS,
  getOperation,
  loadFinish,
  loadEngine,
  loadImplementation,
  MULTI_OUTPUT_OPS,
  SOURCE_OPS,
} from './registry.ts';
import type { ImagesOptions } from './render.ts';
import { JAVASCRIPT_REMOVED_MESSAGE, type WarningCode } from '../warnings.ts';

/** Adapters may also describe a document; used for the `info` output. @internal */
export interface InfoCapableAdapter<D> extends EngineAdapter<D> {
  info(doc: D, bytes: Uint8Array): DocumentInfo;
}

function hasInfo<D>(engine: EngineAdapter<D>): engine is InfoCapableAdapter<D> {
  return typeof (engine as Partial<InfoCapableAdapter<D>>).info === 'function';
}

function canRender<D>(engine: EngineAdapter<D>): engine is RenderCapableAdapter<D> {
  return typeof (engine as Partial<RenderCapableAdapter<D>>).renderPage === 'function';
}

/** @internal */
export interface ExecuteOptions extends RunOptions {
  readonly inputs: Readonly<Record<string, BinaryInput>>;
  /** Input file names (without extension) known by the caller (inputs read on another thread). */
  readonly names?: Readonly<Record<string, string>>;
  /** Images after the first one, of the image files with several that the caller converted. */
  readonly moreImages?: Readonly<Record<string, readonly Uint8Array[]>>;
  readonly secrets?: Readonly<Record<string, string>>;
}

const pdfOutputOptions = z.strictObject({
  incremental: z.optional(z.boolean()),
  deterministic: z.optional(z.boolean()),
  linearize: z.optional(z.boolean()),
  keepJavaScript: z.optional(z.boolean()),
});
const pdfsOutputOptions = z.strictObject({
  deterministic: z.optional(z.boolean()),
  linearize: z.optional(z.boolean()),
  keepJavaScript: z.optional(z.boolean()),
});
/** Options of the `text` output. @internal */
export interface TextOptions {
  readonly pages?: JsonPageSelection | undefined;
  readonly withPositions?: boolean | undefined;
  /** `markdown`: `toMarkdown()`. */
  readonly format?: 'plain' | 'markdown' | undefined;
}

/** Options of the `tables` output (`toTables()`). @internal */
export interface TablesOptions {
  readonly pages?: JsonPageSelection | undefined;
}

/** Options of the `imageFiles` output (`extractImages()`). @internal */
export interface ImageFilesOptions {
  readonly pages?: JsonPageSelection | undefined;
  readonly minSize?: number | undefined;
}

const imageFilesOutputOptions: z.core.$ZodType<ImageFilesOptions> = z.strictObject({
  pages: z.optional(pageSelectionSchema),
  minSize: z.optional(z.int().check(z.gte(0), z.lte(100_000))),
});

const tablesOutputOptions: z.core.$ZodType<TablesOptions> = z.strictObject({
  pages: z.optional(pageSelectionSchema),
});

const textOutputOptions: z.core.$ZodType<TextOptions> = z.strictObject({
  pages: z.optional(pageSelectionSchema),
  withPositions: z.optional(z.boolean()),
  format: z.optional(z.enum(['plain', 'markdown'])),
});
/** @internal */
export const imagesOutputOptions: z.core.$ZodType<ImagesOptions> = z.strictObject({
  pages: z.optional(pageSelectionSchema),
  format: z.optional(z.enum(['png', 'jpeg', 'webp'])),
  dpi: z.optional(z.number().check(z.gte(1), z.lte(2400))),
  quality: z.optional(z.int().check(z.minimum(1), z.maximum(100))),
  background: z.optional(z.union([colorSchema, z.literal('transparent')])),
});

/** The method that gives each output: what the caller wrote, unless the recipe was hand-made. */
const METHODS: Readonly<Record<Recipe['output']['kind'], string>> = {
  pdf: 'save()',
  pdfs: 'saveAll()',
  images: 'toImages()',
  text: 'toText()',
  tables: 'toTables()',
  imageFiles: 'extractImages()',
  info: 'info()',
};

function outputOptions<T>(
  schema: z.core.$ZodType<T>,
  output: Exclude<Recipe['output'], { kind: 'info' }>,
): T {
  const value = output.options ?? {};
  const result = z.safeParse(schema, value);
  if (!result.success) {
    const issues = explain(result.error, value);
    throw new PdfBastionError(
      'INVALID_ARGUMENT',
      `Invalid options for ${METHODS[output.kind]}: ${problemText(issues)}`,
      { details: { issues } },
    );
  }
  return result.data;
}

function isRef<K extends '$input' | '$secret'>(value: unknown, key: K): value is Record<K, string> {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    Object.keys(value).length === 1 &&
    typeof (value as Record<string, unknown>)[key] === 'string'
  );
}

/** Replace `$secret` references by their values and check `$input` references. */
function resolveArgs(
  value: JsonValue,
  secrets: Readonly<Record<string, string>>,
  inputIds: ReadonlySet<string>,
  path: string,
): JsonValue {
  if (Array.isArray(value)) {
    return (value as readonly JsonValue[]).map((v, i) =>
      resolveArgs(v, secrets, inputIds, `${path}[${i}]`),
    );
  }
  if (typeof value !== 'object' || value === null) return value;
  if (isRef(value, '$secret')) return secretValue(value.$secret, secrets, path);
  if (isRef(value, '$input')) {
    if (!inputIds.has(value.$input)) {
      throw new PdfBastionError('INVALID_RECIPE', `${path}: unknown input "${value.$input}".`, {
        details: { path, input: value.$input },
      });
    }
    return value;
  }
  const out: Record<string, JsonValue> = {};
  for (const [k, v] of Object.entries(value))
    out[k] = resolveArgs(v, secrets, inputIds, `${path}.${k}`);
  return out;
}

function secretValue(
  name: string,
  secrets: Readonly<Record<string, string>>,
  path: string,
): string {
  const value = Object.hasOwn(secrets, name) ? secrets[name] : undefined;
  if (typeof value !== 'string') {
    throw new PdfBastionError('INVALID_ARGUMENT', `${path}: secret "${name}" was not provided.`, {
      details: { path, secret: name },
    });
  }
  return value;
}

function inputPassword(
  input: RecipeInput,
  secrets: Readonly<Record<string, string>>,
): string | undefined {
  if (input.password === undefined) return undefined;
  if (typeof input.password === 'string') return input.password;
  return secretValue(input.password.$secret, secrets, `inputs.${input.id}.password`);
}

/** @internal */
export function abortError(): PdfBastionError {
  return new PdfBastionError('ABORTED', 'The run was aborted.');
}

/** @internal */
export function timeoutError(timeoutMs: number): PdfBastionError {
  return new PdfBastionError(
    'LIMIT_EXCEEDED',
    `The run took longer than limits.timeoutMs (${timeoutMs} ms).`,
    { details: { limit: 'timeoutMs', max: timeoutMs } },
  );
}

function wrap(error: unknown, op: string | undefined): PdfBastionError {
  if (isPdfBastionError(error)) return error;
  return new PdfBastionError(
    'INTERNAL',
    op ? `Operation "${op}" failed unexpectedly.` : 'Unexpected failure.',
    { details: op ? { op } : {}, cause: error },
  );
}

/** @internal */
export interface PlannedStep {
  readonly op: string;
  readonly definition: OperationDefinition;
  readonly args: unknown;
}

/** A validated recipe, ready to run. @internal */
export interface Plan {
  readonly recipe: Recipe;
  /** The main PDF; `undefined` when the first step creates the document (`fromImages`). */
  readonly main: RecipeInput | undefined;
  readonly steps: readonly PlannedStep[];
  readonly output: Recipe['output'];
  readonly saveOptions: {
    deterministic: boolean;
    keepJavaScript: boolean;
    incremental: boolean;
    linearize: boolean;
  };
  /** Options of the `images` output. */
  readonly imageOptions: ImagesOptions | undefined;
  /** Options of the `text` output. */
  readonly textOptions: TextOptions | undefined;
  /** Options of the `imageFiles` output. */
  readonly tablesOptions: TablesOptions | undefined;
  readonly imageFilesOptions: ImageFilesOptions | undefined;
}

/**
 * `protect` encrypts the document its engine saves: it must reach the output. It has no effect on
 * images, text or split parts, and a later step on another engine would get the document through
 * a save without the passwords.
 */
function checkProtect(
  steps: readonly PlannedStep[],
  output: Recipe['output']['kind'],
  incremental: boolean,
): void {
  const at = steps.findIndex((step) => step.op === 'protect');
  const protect = steps[at];
  if (!protect) return;
  if (output !== 'pdf') {
    const what =
      output === 'images'
        ? 'rendered images'
        : output === 'text'
          ? 'extracted text'
          : output === 'tables'
            ? 'extracted tables'
            : output === 'imageFiles'
              ? 'extracted images'
              : 'document info';
    throw new PdfBastionError(
      'INVALID_ARGUMENT',
      output === 'pdfs'
        ? 'protect() does not carry over to the parts of a split: protect each part instead.'
        : `protect() has no effect on ${what}: remove it, or save the PDF instead.`,
    );
  }
  if (incremental) {
    throw new PdfBastionError(
      'INVALID_ARGUMENT',
      'protect() encrypts every object of the file: it cannot be saved incrementally.',
    );
  }
  for (const later of steps.slice(at + 1)) {
    if (later.op === 'unlock') {
      throw new PdfBastionError(
        'INVALID_ARGUMENT',
        'unlock() after protect() undoes it: remove one.',
      );
    }
    if (
      later.definition.engine !== protect.definition.engine ||
      (later.definition.finish !== undefined &&
        later.definition.finish.engine !== protect.definition.engine)
    ) {
      throw new PdfBastionError(
        'INVALID_ARGUMENT',
        `Put protect() after "${later.op}": that step runs on another engine, which would get the document without its new passwords.`,
        { details: { op: later.op } },
      );
    }
  }
}

/**
 * Validate a recipe without reading any file: recipe shape, inputs, registered operations,
 * arguments, secrets and output.
 *
 * @internal
 */
export function planRecipe(
  recipeValue: Recipe | RecipeV1,
  inputs: Readonly<Record<string, unknown>>,
  secrets: Readonly<Record<string, string>>,
): Plan {
  const recipe = parseRecipe(recipeValue);
  const inputIds = new Set(recipe.inputs.map((i) => i.id));
  const source = recipe.steps[0] !== undefined && SOURCE_OPS.has(recipe.steps[0].op);
  const main = source ? undefined : recipe.inputs[0];
  if (!source && main?.kind !== 'pdf') {
    throw new PdfBastionError(
      'INVALID_RECIPE',
      'The first recipe input must be the main PDF, unless the recipe starts with "fromImages", "fromText", "fromMarkdown" or "fromSVG".',
    );
  }
  if (source && recipe.inputs[0]?.kind === 'pdf') {
    throw new PdfBastionError(
      'INVALID_RECIPE',
      `A recipe starting with "${recipe.steps[0]?.op ?? ''}" has no main PDF: its first input must be a file of that step.`,
    );
  }
  recipe.steps.forEach((step, index) => {
    if (index > 0 && SOURCE_OPS.has(step.op)) {
      throw new PdfBastionError('INVALID_RECIPE', `"${step.op}" must be the first step.`, {
        details: { op: step.op, step: index },
      });
    }
  });
  for (const input of recipe.inputs) {
    if (!Object.hasOwn(inputs, input.id)) {
      throw new PdfBastionError(
        'INVALID_ARGUMENT',
        `Missing bytes for recipe input "${input.id}".`,
        {
          details: { input: input.id },
        },
      );
    }
  }
  const steps: PlannedStep[] = recipe.steps.map((step, index) => {
    const definition = getOperation(step.op);
    const resolved = resolveArgs(step.args, secrets, inputIds, `steps[${index}].args`);
    return { op: step.op, definition, args: definition.parse(resolved) };
  });
  steps.forEach((step, index) => {
    if (MULTI_OUTPUT_OPS.has(step.definition.op) && index !== steps.length - 1) {
      throw new PdfBastionError('INVALID_RECIPE', `"${step.op}" must be the last step.`, {
        details: { op: step.op, step: index },
      });
    }
  });
  const last = steps.at(-1);
  const multi = last !== undefined && MULTI_OUTPUT_OPS.has(last.definition.op);
  if (multi !== (recipe.output.kind === 'pdfs')) {
    throw new PdfBastionError(
      'INVALID_RECIPE',
      multi
        ? `A recipe ending with "${last.op}" must have output kind "pdfs".`
        : 'Output kind "pdfs" needs a recipe ending with "split".',
    );
  }
  const output = recipe.output;
  const textOptions = output.kind === 'text' ? outputOptions(textOutputOptions, output) : undefined;
  if (textOptions?.format === 'markdown' && textOptions.withPositions === true) {
    throw new PdfBastionError(
      'INVALID_ARGUMENT',
      'Markdown has no positions: leave out withPositions.',
    );
  }
  const tablesOptions =
    output.kind === 'tables' ? outputOptions(tablesOutputOptions, output) : undefined;
  const imageFilesOptions =
    output.kind === 'imageFiles' ? outputOptions(imageFilesOutputOptions, output) : undefined;
  let imageOptions: ImagesOptions | undefined;
  if (output.kind === 'images') {
    imageOptions = outputOptions(imagesOutputOptions, output);
    if (imageOptions.background === 'transparent' && imageOptions.format === 'jpeg') {
      throw new PdfBastionError(
        'INVALID_ARGUMENT',
        'JPEG has no transparency: use PNG or WebP for a transparent background.',
      );
    }
  }
  const pdfOptions =
    output.kind === 'pdf'
      ? outputOptions(pdfOutputOptions, output)
      : output.kind === 'pdfs'
        ? outputOptions(pdfsOutputOptions, output)
        : {};
  const incremental = 'incremental' in pdfOptions && pdfOptions.incremental === true;
  const linearize = pdfOptions.linearize === true;
  if (incremental && linearize) {
    throw new PdfBastionError(
      'INVALID_ARGUMENT',
      'An incremental save only adds to the end of the file: it cannot be linearized.',
    );
  }
  checkProtect(steps, output.kind, incremental);
  const removing = steps.find((step) => step.op === 'sanitize' || step.op === 'redact');
  if (incremental && removing) {
    throw new PdfBastionError(
      'INVALID_ARGUMENT',
      `${removing.op}() removes data that an incremental save would keep in the file: save without incremental.`,
    );
  }
  return {
    recipe,
    main,
    steps,
    output,
    saveOptions: {
      deterministic: pdfOptions.deterministic === true,
      keepJavaScript: pdfOptions.keepJavaScript === true,
      incremental,
      linearize,
    },
    imageOptions,
    textOptions,
    tablesOptions,
    imageFilesOptions,
  };
}

/** @internal */
export async function execute(
  recipeValue: Recipe | RecipeV1,
  options: ExecuteOptions,
): Promise<RecipeResult> {
  const config = getConfig();
  const secrets = options.secrets ?? {};
  const {
    recipe,
    main,
    steps,
    output,
    saveOptions,
    imageOptions,
    textOptions,
    tablesOptions,
    imageFilesOptions,
  } = planRecipe(recipeValue, options.inputs, secrets);
  const incremental = saveOptions.incremental;

  // Abort and timeout.
  const controller = new AbortController();
  const onAbort = (): void => {
    const reason: unknown = options.signal?.reason;
    controller.abort(isPdfBastionError(reason) ? reason : abortError());
  };
  if (options.signal?.aborted) throw abortError();
  options.signal?.addEventListener('abort', onAbort, { once: true });
  const timer =
    config.limits.timeoutMs === undefined
      ? undefined
      : setTimeout(() => {
          controller.abort(timeoutError(config.limits.timeoutMs ?? 0));
        }, config.limits.timeoutMs);
  const signal = controller.signal;
  const reason = (): Error => (signal.reason instanceof Error ? signal.reason : abortError());
  const check = (): void => {
    if (signal.aborted) throw reason();
  };
  const guard = <T>(promise: Promise<T>): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      if (signal.aborted) {
        reject(reason());
        return;
      }
      const stop = (): void => {
        reject(reason());
      };
      signal.addEventListener('abort', stop, { once: true });
      promise.then(
        (value) => {
          signal.removeEventListener('abort', stop);
          resolve(value);
        },
        (error: unknown) => {
          signal.removeEventListener('abort', stop);
          reject(error instanceof Error ? error : new Error(String(error)));
        },
      );
    });

  // Progress: load + one unit per step + save.
  const units = steps.length + 2;
  let lastPercent = 0;
  const progress = (stage: Progress['stage'], done: number, step = -1, op?: string): void => {
    if (!options.onProgress) return;
    const percent = Math.max(lastPercent, Math.min(100, Math.round((done / units) * 100)));
    lastPercent = percent;
    const event: { -readonly [K in keyof Progress]: Progress[K] } = {
      percent,
      step,
      stepCount: steps.length,
      stage,
    };
    if (op !== undefined) event.op = op as OpName;
    options.onProgress(event);
  };
  const warn = (code: WarningCode, message: string, page?: number): void => {
    options.onWarning?.(page === undefined ? { code, message } : { code, message, page });
  };

  const opened: { engine: EngineAdapter; doc: unknown }[] = [];
  const names = new Map<string, string | undefined>();
  const bytesCache = new Map<string, Uint8Array>();
  const moreImages = new Map(Object.entries(options.moreImages ?? {}));
  const readBytes = async (id: string): Promise<Uint8Array> => {
    const cached = bytesCache.get(id);
    if (cached) return cached;
    const source = options.inputs[id];
    if (source === undefined)
      throw new PdfBastionError('INVALID_ARGUMENT', `Missing bytes for recipe input "${id}".`);
    const read = await guard(readInput(source, config.limits.maxInputBytes));
    let { bytes } = read;
    if (recipe.inputs.some((input) => input.id === id && input.kind === 'image')) {
      const [[first, ...others] = [bytes]] = await guard(convertImages([bytes], { signal, warn }));
      bytes = first;
      if (others.length > 0) moreImages.set(id, others);
    }
    bytesCache.set(id, bytes);
    names.set(id, options.names?.[id] ?? read.name);
    return bytes;
  };
  const open = async (
    engine: EngineAdapter,
    bytes: Uint8Array,
    password: string | undefined,
    forIncremental: boolean,
  ): Promise<unknown> => {
    const doc = await guard(
      engine.open(bytes, {
        ...(password === undefined ? {} : { password }),
        ...(forIncremental ? { incremental: true } : {}),
      }),
    );
    opened.push({ engine, doc });
    const pages = engine.pageCount(doc);
    if (pages > config.limits.maxPages) {
      throw new PdfBastionError(
        'LIMIT_EXCEEDED',
        `Document has ${pages} pages, above limits.maxPages (${config.limits.maxPages}).`,
        {
          details: { limit: 'maxPages', pages, max: config.limits.maxPages },
        },
      );
    }
    return doc;
  };

  const repairs = steps.some((step) => step.op === 'repair');

  /** Rebuild what is left of a damaged file, and open that. */
  const openRescued = async (engine: EngineAdapter, bytes: Uint8Array): Promise<unknown> => {
    const { rescue } = await guard(import('../engines/pdf-lib/rescue.ts'));
    const { bytes: rebuilt, pages, expected, orderLost } = await guard(rescue(bytes));
    const doc = await open(engine, rebuilt, undefined, false);
    let found = 'its pages could be read, but some of their content may be missing.';
    if (expected === undefined) {
      found = `${pages} page(s) could be read. Others, or some of their content, may be missing.`;
    } else if (expected > pages) {
      found = `${pages} of its ${expected} pages could be read, and their content may be incomplete.`;
    }
    if (orderLost) found += ' The list of its pages is lost: check their order.';
    warn('REPAIR_INCOMPLETE', `The file is damaged or cut: ${found}`);
    return doc;
  };

  /**
   * Open the main file. `repair` is there to read what PDFium refuses, such as a file cut before
   * its end: what is left of it is rebuilt first.
   */
  const openMain = async (
    engine: EngineAdapter,
    bytes: Uint8Array,
    password: string | undefined,
  ): Promise<unknown> => {
    const rescuable = engine.id === 'pdfium' && repairs;
    let doc: unknown;
    try {
      doc = await open(engine, bytes, password, incremental);
    } catch (error) {
      if (!rescuable || !isPdfBastionError(error, 'CORRUPT_FILE')) throw error;
      return openRescued(engine, bytes);
    }
    // PDFium opens a file that lost the list of its pages, and finds none.
    if (!rescuable || engine.pageCount(doc) > 0) return doc;
    try {
      return await openRescued(engine, bytes);
    } catch (error) {
      if (!isPdfBastionError(error, 'CORRUPT_FILE')) throw error;
      return doc;
    }
  };

  // Reading an encrypted file (info, images, text) is fine, also after steps: no PDF is given back.
  // Writing one needs an explicit choice.
  const writes = output.kind === 'pdf' || output.kind === 'pdfs';

  let current: string | undefined;
  try {
    progress('load', 0);
    const mainBytes = main === undefined ? undefined : await readBytes(main.id);
    check();

    // Rendering an unchanged document opens it with PDFium directly.
    const firstEngine: EngineId =
      steps.find((s) => !CURRENT_ENGINE_OPS.has(s.definition.op))?.definition.engine ??
      (['images', 'text', 'tables', 'imageFiles'].includes(output.kind) ? 'pdfium' : 'pdf-lib');
    let engine = await guard(loadEngine(firstEngine));
    progress('open', 1);
    let doc: unknown;
    if (main === undefined || mainBytes === undefined) {
      const create = engine.create?.bind(engine);
      if (!create) {
        throw new PdfBastionError(
          'UNSUPPORTED_OPERATION',
          `The "${engine.id}" engine cannot create documents.`,
        );
      }
      doc = await guard(create());
      opened.push({ engine, doc });
    } else {
      doc = await openMain(engine, mainBytes, inputPassword(main, secrets));
      if (writes && engine.wasEncrypted(doc)) {
        if (!steps.some((s) => s.op === 'unlock' || s.op === 'protect')) {
          throw new PdfBastionError(
            'ENCRYPTION_CHOICE_REQUIRED',
            'The input is encrypted: add unlock() to remove the encryption, or protect() to encrypt the result again.',
          );
        }
        // A file that opens without a password may still restrict changes with an owner
        // password: removing or replacing its encryption needs one of its passwords.
        if (!inputPassword(main, secrets)) {
          throw new PdfBastionError(
            'PASSWORD_REQUIRED',
            'The document is protected by an owner password: pass it to unlock or change its protection.',
          );
        }
      }
    }

    /** Hand the current document over to another engine, through its saved bytes. */
    const switchEngine = async (id: EngineId): Promise<void> => {
      const bytes = await guard(
        engine.save(doc, { deterministic: true, keepJavaScript: true, incremental }),
      );
      engine = await guard(loadEngine(id));
      try {
        doc = await open(engine, bytes, undefined, incremental);
      } catch (error) {
        // PDFium reads lists of pages that pdf-lib does not, and saves them as they are.
        if (!repairs || !isPdfBastionError(error, 'CORRUPT_FILE')) throw error;
        doc = await openRescued(engine, bytes);
      }
    };

    const readKnown = async (ref: InputRef): Promise<Uint8Array> => {
      if (!recipe.inputs.some((i) => i.id === ref.$input)) {
        throw new PdfBastionError('INVALID_RECIPE', `Unknown input "${ref.$input}".`);
      }
      return readBytes(ref.$input);
    };
    /** Image inputs whose other pages were left out, told once. */
    const firstOnly = new Set<string>();

    const contextFor = (
      activeEngine: EngineAdapter,
      activeDoc: unknown,
      stepProgress: (done: number) => void,
    ): OperationContext => ({
      engine: activeEngine,
      doc: activeDoc,
      name: main === undefined ? undefined : names.get(main.id),
      signal,
      warn,
      progress: stepProgress,
      openInput: async (ref: InputRef) => {
        const input = recipe.inputs.find((i) => i.id === ref.$input);
        if (!input) throw new PdfBastionError('INVALID_RECIPE', `Unknown input "${ref.$input}".`);
        const password = inputPassword(input, secrets);
        const added = await open(activeEngine, await readBytes(input.id), password, false);
        // As for the main input: what opens without a password may restrict changes, and only
        // its owner password lifts that. Its pages would lose the restrictions.
        if (writes && activeEngine.wasEncrypted(added) && !password) {
          throw new PdfBastionError(
            'PASSWORD_REQUIRED',
            `The added file "${names.get(ref.$input) ?? ref.$input}" is protected by an owner password: pass it with the file.`,
            { details: { input: ref.$input } },
          );
        }
        return added;
      },
      inputName: (ref: InputRef) => names.get(ref.$input),
      readInput: async (ref: InputRef) => {
        const bytes = await readKnown(ref);
        const others = moreImages.get(ref.$input)?.length ?? 0;
        if (others > 0 && !firstOnly.has(ref.$input)) {
          firstOnly.add(ref.$input);
          warn(
            'IMAGE_PAGES_IGNORED',
            `The image "${names.get(ref.$input) ?? ref.$input}" has ${others + 1} pages: only the first one is used.`,
          );
        }
        return bytes;
      },
      readImages: async (ref: InputRef) => [
        await readKnown(ref),
        ...(moreImages.get(ref.$input) ?? []),
      ],
    });

    let outputs: readonly OperationOutput[] | undefined;
    for (const [index, step] of steps.entries()) {
      check();
      current = step.op;
      progress('run', index + 1, index, step.op);
      const stepProgress = (done: number): void => {
        progress('run', index + 1 + Math.max(0, Math.min(1, done)), index, step.op);
      };
      if (step.definition.engine !== engine.id && !CURRENT_ENGINE_OPS.has(step.definition.op)) {
        await switchEngine(step.definition.engine);
      }
      const implementation = await guard(loadImplementation(step.definition));
      const result = await guard(
        implementation.run(contextFor(engine, doc, stepProgress), step.args),
      );
      const { finish } = step.definition;
      if (finish && !result) {
        if (finish.engine !== engine.id) await switchEngine(finish.engine);
        const finishing = await guard(loadFinish(step.definition, finish));
        await guard(finishing.run(contextFor(engine, doc, stepProgress), step.args));
      }
      if (result) {
        if (!MULTI_OUTPUT_OPS.has(step.definition.op)) {
          throw new PdfBastionError(
            'INTERNAL',
            `Operation "${step.op}" returned documents but is not a multi-output operation.`,
          );
        }
        outputs = result;
        for (const part of result) opened.push({ engine, doc: part.doc });
      } else {
        const pages = engine.pageCount(doc);
        if (pages > config.limits.maxPages) {
          throw new PdfBastionError(
            'LIMIT_EXCEEDED',
            `Document has ${pages} pages, above limits.maxPages (${config.limits.maxPages}).`,
            {
              details: { limit: 'maxPages', pages, max: config.limits.maxPages },
            },
          );
        }
      }
    }
    current = undefined;
    check();
    progress('save', steps.length + 1);

    // Once, even when `split` saves several files.
    let scriptsRemoved = false;
    const onJavaScriptRemoved = (): void => {
      if (scriptsRemoved) return;
      scriptsRemoved = true;
      warn('JAVASCRIPT_REMOVED', JAVASCRIPT_REMOVED_MESSAGE);
    };

    let result: RecipeResult;
    if (output.kind === 'pdfs') {
      const files: OutputFile[] = [];
      for (const part of outputs ?? []) {
        check();
        const bytes = exact(
          await guard(
            engine.save(part.doc, { ...saveOptions, incremental: false, onJavaScriptRemoved }),
          ),
        );
        files.push({ name: `${part.name}.pdf`, bytes, mimeType: 'application/pdf' });
      }
      result = { kind: 'pdfs', files };
    } else if (output.kind === 'info') {
      if (!hasInfo(engine)) {
        throw new PdfBastionError(
          'UNSUPPORTED_OPERATION',
          `The "${engine.id}" engine cannot describe documents.`,
        );
      }
      const bytes =
        steps.length === 0 && mainBytes !== undefined
          ? mainBytes
          : await guard(engine.save(doc, { ...saveOptions, incremental: false }));
      result = { kind: 'info', info: engine.info(doc, bytes) };
    } else if (output.kind === 'images') {
      if (engine.id !== 'pdfium') await switchEngine('pdfium');
      const renderer = engine;
      if (!canRender(renderer)) {
        throw new PdfBastionError(
          'UNSUPPORTED_OPERATION',
          `The "${renderer.id}" engine cannot render pages.`,
        );
      }
      const { renderImages } = await guard(import('./render.ts'));
      const images = await guard(renderImages(renderer, doc, imageOptions ?? {}, check));
      result = { kind: 'images', images };
    } else if (output.kind === 'text') {
      if (engine.id !== 'pdfium') await switchEngine('pdfium');
      const { extractText } = await guard(import('./text.ts'));
      result = {
        kind: 'text',
        text: await guard(extractText(engine, doc, textOptions ?? {}, check)),
      };
    } else if (output.kind === 'tables') {
      if (engine.id !== 'pdfium') await switchEngine('pdfium');
      const { extractTables } = await guard(import('./text.ts'));
      result = {
        kind: 'tables',
        tables: await guard(extractTables(engine, doc, tablesOptions ?? {}, check)),
      };
    } else if (output.kind === 'imageFiles') {
      if (engine.id !== 'pdfium') await switchEngine('pdfium');
      const { extractImages } = await guard(import('../engines/pdfium/images.ts'));
      result = {
        kind: 'imageFiles',
        files: await guard(extractImages(engine, doc, imageFilesOptions ?? {}, check, warn)),
      };
    } else {
      // Only pdf-lib finds and removes JavaScript, and orders the file for the web.
      const needsPdfLib = saveOptions.linearize || !saveOptions.keepJavaScript;
      if (needsPdfLib && engine.id !== 'pdf-lib') await switchEngine('pdf-lib');
      result = {
        kind: 'pdf',
        bytes: exact(await guard(engine.save(doc, { ...saveOptions, onJavaScriptRemoved }))),
      };
    }
    progress('save', units);
    return result;
  } catch (error) {
    throw wrap(error, current);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    options.signal?.removeEventListener('abort', onAbort);
    for (const { engine, doc } of opened.reverse()) {
      try {
        await engine.close(doc);
      } catch {
        // Closing only frees memory; a failure there must not hide the run's own result.
      }
    }
  }
}
