/**
 * Turns the live arguments recorded by a pipeline (bytes, Blobs, passwords, RegExps, Dates)
 * into a JSON recipe plus the files and secrets it references.
 */
import type { BinaryInput, NamedPdfInput, OpenOptions, PdfInput } from '../api/inputs.ts';
import type { OpName } from '../api/operations.ts';
import type {
  InputKind,
  JsonValue,
  Recipe,
  RecipeInput,
  RecipeOutput,
  RecipeStep,
  SecretRef,
} from '../api/recipe.ts';
import { PdfBastionError } from '../errors.ts';
import { checkOptions } from './explain.ts';
import { isBinaryInput } from '../runtime/read-input.ts';

/** A step as recorded by the builder, before compilation. @internal */
export interface LiveStep {
  readonly op: OpName;
  readonly args: unknown;
}

/** @internal */
export interface CompiledRecipe {
  readonly recipe: Recipe;
  readonly files: Readonly<Record<string, BinaryInput>>;
  readonly secrets: Readonly<Record<string, string>>;
}

interface Entry {
  readonly id: string;
  readonly kind: InputKind;
  readonly value: BinaryInput;
  readonly password: string | undefined;
}

/** Fields that hold secrets, per operation. */
const SECRET_FIELDS: Partial<Record<OpName, readonly string[]>> = {
  protect: ['userPassword', 'ownerPassword'],
};

function isSecretRef(value: unknown): value is SecretRef {
  return (
    typeof value === 'object' &&
    value !== null &&
    Object.keys(value).length === 1 &&
    typeof (value as { $secret?: unknown }).$secret === 'string'
  );
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null) return false;
  const proto = Object.getPrototypeOf(value) as unknown;
  return proto === Object.prototype || proto === null;
}

class Compiler {
  readonly #entries: Entry[] = [];
  readonly #secrets: Record<string, string> = {};
  readonly #includeSecrets: boolean;

  constructor(includeSecrets: boolean) {
    this.#includeSecrets = includeSecrets;
  }

  /** Reserve an input and return its id. */
  input(value: unknown, kind: InputKind, options: OpenOptions = {}, path = 'input'): string {
    if (!isBinaryInput(value)) {
      throw new PdfBastionError(
        'INVALID_INPUT',
        `${path}: expected Uint8Array, ArrayBuffer, Blob/File, ReadableStream or (Node) a file path.`,
        { details: { path } },
      );
    }
    if (options.id !== undefined && (typeof options.id !== 'string' || options.id === '')) {
      throw new PdfBastionError('INVALID_ARGUMENT', `${path}: id must be a non-empty string.`);
    }
    if (options.password !== undefined && typeof options.password !== 'string') {
      throw new PdfBastionError('INVALID_ARGUMENT', `${path}: password must be a string.`);
    }
    const same = this.#entries.find(
      (e) =>
        e.value === value &&
        e.kind === kind &&
        e.password === options.password &&
        (options.id === undefined || options.id === e.id),
    );
    if (same) return same.id;
    let id = options.id;
    if (id !== undefined) {
      const taken = this.#entries.find((e) => e.id === id);
      if (taken) {
        throw new PdfBastionError(
          'INVALID_ARGUMENT',
          `Input id "${id}" is used by two different inputs.`,
          {
            details: { id },
          },
        );
      }
    } else {
      let n = this.#entries.length + 1;
      while (this.#entries.some((e) => e.id === `input-${n}`)) n += 1;
      id = `input-${n}`;
    }
    this.#entries.push({ id, kind, value, password: options.password });
    return id;
  }

  secret(value: unknown, name: string, path: string): JsonValue {
    if (isSecretRef(value)) return { $secret: value.$secret };
    if (typeof value !== 'string') {
      throw new PdfBastionError('INVALID_ARGUMENT', `${path}: expected a string or { $secret }.`, {
        details: { path },
      });
    }
    if (this.#includeSecrets) return value;
    let key = name;
    for (let n = 2; key in this.#secrets && this.#secrets[key] !== value; n += 1)
      key = `${name}-${n}`;
    this.#secrets[key] = value;
    return { $secret: key };
  }

  pdfSource(source: unknown, path: string): JsonValue {
    if (isPlainObject(source) && 'input' in source) {
      checkOptions(path, source, ['input', 'id', 'password']);
      const named = source as unknown as NamedPdfInput;
      const options: { id?: string; password?: string } = {};
      if (named.id !== undefined) options.id = named.id;
      if (named.password !== undefined) options.password = named.password;
      return { $input: this.input(named.input, 'pdf', options, path) };
    }
    return { $input: this.input(source, 'pdf', {}, path) };
  }

  /** Convert a live argument value to JSON. */
  json(
    op: OpName,
    value: unknown,
    path: string,
    key: string | undefined,
    parentKey: string | undefined,
  ): JsonValue | undefined {
    if (value === undefined) return undefined;
    if (value === null || typeof value === 'string' || typeof value === 'boolean') {
      if (typeof value === 'string' && key !== undefined && this.#isFileKey(op, key, parentKey)) {
        return { $input: this.input(value, this.#fileKind(op, key, parentKey), {}, path) };
      }
      return value;
    }
    if (typeof value === 'number') {
      if (!Number.isFinite(value)) {
        throw new PdfBastionError('INVALID_ARGUMENT', `${path}: numbers must be finite.`, {
          details: { path },
        });
      }
      return value;
    }
    if (value instanceof Date) {
      if (Number.isNaN(value.getTime())) {
        throw new PdfBastionError('INVALID_ARGUMENT', `${path}: invalid Date.`, {
          details: { path },
        });
      }
      return value.toISOString();
    }
    if (value instanceof RegExp) return { source: value.source, flags: value.flags };
    if (isBinaryInput(value)) {
      if (key !== undefined && this.#isFileKey(op, key, parentKey)) {
        return { $input: this.input(value, this.#fileKind(op, key, parentKey), {}, path) };
      }
      throw new PdfBastionError('INVALID_ARGUMENT', `${path}: file data is not allowed here.`, {
        details: { path },
      });
    }
    if (Array.isArray(value)) {
      return value.map(
        (item: unknown, i) => this.json(op, item, `${path}[${i}]`, undefined, key) ?? null,
      );
    }
    if (isSecretRef(value)) return { $secret: value.$secret };
    if (isPlainObject(value)) {
      if (typeof value['$input'] === 'string' && Object.keys(value).length === 1) {
        return { $input: value['$input'] };
      }
      const out: Record<string, JsonValue> = {};
      for (const [k, v] of Object.entries(value)) {
        const converted = this.json(op, v, `${path}.${k}`, k, key);
        if (converted !== undefined) out[k] = converted;
      }
      return out;
    }
    throw new PdfBastionError('INVALID_ARGUMENT', `${path}: unsupported value (${typeof value}).`, {
      details: { path },
    });
  }

  #isFileKey(op: OpName, key: string, parentKey: string | undefined): boolean {
    if (key === 'image') return true;
    if (key === 'file') return op === 'addAttachment' || parentKey === 'font';
    if (key === 'language') return op === 'ocr';
    if (key === 'source') return op === 'fromText' || op === 'fromMarkdown' || op === 'fromSVG';
    return (
      (op === 'fromMarkdown' || op === 'fromSVG') &&
      (parentKey === 'images' || parentKey === 'fonts')
    );
  }

  #fileKind(op: OpName, key: string, parentKey: string | undefined): InputKind {
    if (key === 'image' || parentKey === 'images') return 'image';
    if (parentKey === 'font' || parentKey === 'fonts') return 'font';
    return 'file';
  }

  step(step: LiveStep, index: number): RecipeStep {
    const path = `steps[${index}].${step.op}`;
    if (!isPlainObject(step.args)) {
      throw new PdfBastionError('INVALID_ARGUMENT', `"${step.op}" needs an object of options.`);
    }
    const args: Record<string, JsonValue> = {};
    const secretFields = SECRET_FIELDS[step.op] ?? [];
    for (const [key, value] of Object.entries(step.args)) {
      if (value === undefined) continue;
      const at = `${path}.${key}`;
      if (step.op === 'merge' && key === 'inputs') {
        if (!Array.isArray(value)) {
          throw new PdfBastionError('INVALID_ARGUMENT', `${at}: expected an array of PDF inputs.`);
        }
        args[key] = value.map((source: unknown, i) => this.pdfSource(source, `${at}[${i}]`));
      } else if (step.op === 'fromImages' && key === 'images') {
        if (!Array.isArray(value)) {
          throw new PdfBastionError('INVALID_ARGUMENT', `${at}: expected an array of images.`);
        }
        args[key] = value.map((image: unknown, i) =>
          isPlainObject(image)
            ? (this.json(step.op, image, `${at}[${i}]`, undefined, key) ?? null)
            : { $input: this.input(image, 'image', {}, `${at}[${i}]`) },
        );
      } else if (secretFields.includes(key)) {
        args[key] = this.secret(value, key, at);
      } else {
        const converted = this.json(step.op, value, at, key, undefined);
        if (converted !== undefined) args[key] = converted;
      }
    }
    return { op: step.op, args };
  }

  inputs(): { inputs: RecipeInput[]; files: Record<string, BinaryInput> } {
    const files: Record<string, BinaryInput> = {};
    const inputs = this.#entries.map((e): RecipeInput => {
      files[e.id] = e.value;
      if (e.password === undefined) return { id: e.id, kind: e.kind };
      return {
        id: e.id,
        kind: e.kind,
        password: this.#includeSecrets
          ? e.password
          : (this.secret(e.password, `${e.id}.password`, e.id) as unknown as SecretRef),
      };
    });
    return { inputs, files };
  }

  get secrets(): Record<string, string> {
    return this.#secrets;
  }
}

/**
 * @param main The PDF given to `pdf(input)`; `undefined` when the first step creates the document
 *   (`fromImages`, `fromText`, `fromMarkdown`, `fromSVG`).
 * @internal
 */
export function compile(
  main: { readonly input: PdfInput; readonly options: OpenOptions } | undefined,
  steps: readonly LiveStep[],
  output: RecipeOutput,
  includeSecrets: boolean,
): CompiledRecipe {
  const compiler = new Compiler(includeSecrets);
  if (main) {
    checkOptions('pdf()', main.options, ['id', 'password']);
    compiler.input(main.input, 'pdf', main.options, 'pdf(input)');
  }
  const recipeSteps = steps.map((s, i) => compiler.step(s, i));
  const { inputs, files } = compiler.inputs();
  return {
    recipe: { version: 2, inputs, steps: recipeSteps, output },
    files,
    secrets: { ...compiler.secrets },
  };
}
