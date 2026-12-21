/**
 * Plugin registry: which plugin implements which operation, and the engines they bring.
 */
import type { OpName } from '../api/operations.ts';
import type {
  EngineAdapter,
  EngineId,
  ImageConverter,
  OperationDefinition,
  OperationImplementation,
  PdfBastionPlugin,
} from '../api/plugin.ts';
import { PdfBastionError } from '../errors.ts';
import { corePlugin } from '../operations/core-plugin.ts';

interface Registered {
  readonly definition: OperationDefinition;
  readonly plugin: PdfBastionPlugin;
}

const operations = new Map<string, Registered>();
const engineLoaders = new Map<EngineId, () => Promise<EngineAdapter>>();
const engines = new Map<EngineId, Promise<EngineAdapter>>();
const implementations = new Map<OperationDefinition, Promise<OperationImplementation>>();
const plugins = new Map<string, PdfBastionPlugin>();
const converters: ImageConverter[] = [];

/** Package that implements each official operation, for `UNSUPPORTED_OPERATION` messages. */
const PACKAGE_HINTS: Readonly<Record<string, string>> = {
  addAnnotations: '@pdfbastion/annotate',
  removeAnnotations: '@pdfbastion/annotate',
  flattenAnnotations: '@pdfbastion/annotate',
  importXfdf: '@pdfbastion/annotate',
  addFormFields: '@pdfbastion/forms',
  fillForm: '@pdfbastion/forms',
  flattenForm: '@pdfbastion/forms',
  signVisual: '@pdfbastion/forms',
  protect: '@pdfbastion/secure',
  unlock: '@pdfbastion/secure',
  redact: '@pdfbastion/secure',
  sanitize: '@pdfbastion/secure',
  compress: '@pdfbastion/optimize',
  grayscale: '@pdfbastion/optimize',
  ocr: '@pdfbastion/ocr',
};

function isPlugin(value: unknown): value is PdfBastionPlugin {
  if (typeof value !== 'object' || value === null) return false;
  const p = value as Partial<PdfBastionPlugin>;
  return (
    typeof p.name === 'string' &&
    typeof p.version === 'string' &&
    Array.isArray(p.operations) &&
    p.operations.every(
      (d: Partial<OperationDefinition>) =>
        typeof d.op === 'string' &&
        typeof d.engine === 'string' &&
        typeof d.parse === 'function' &&
        typeof d.load === 'function' &&
        (d.finish === undefined ||
          (typeof d.finish.engine === 'string' && typeof d.finish.load === 'function')),
    ) &&
    (p.images === undefined ||
      (Array.isArray(p.images) &&
        p.images.every(
          (c: Partial<ImageConverter>) =>
            typeof c.format === 'string' &&
            typeof c.accepts === 'function' &&
            typeof c.load === 'function',
        )))
  );
}

/**
 * Official packages only work together at the same version: another one brings its own copy of
 * core, whose documents and errors this copy does not know. Checked before the plugin's shape,
 * which may differ between versions.
 */
function checkVersion(plugin: unknown): void {
  const { name, version } = (plugin ?? {}) as { name?: unknown; version?: unknown };
  const expected = corePlugin.version;
  if (typeof name !== 'string' || typeof version !== 'string') return;
  if (!name.startsWith('@pdfbastion/') || version === expected) return;
  throw new PdfBastionError(
    'INVALID_ARGUMENT',
    `${name} is at version ${version}, and the other PDF Bastion packages at ${expected}: they must all have the same version. Install ${name}@${expected}, or update the others to ${version}.`,
    { details: { plugin: name, version, expected } },
  );
}

function register(plugin: PdfBastionPlugin): void {
  const known = plugins.get(plugin.name);
  if (known) {
    if (known === plugin || known.version === plugin.version) return;
    throw new PdfBastionError(
      'INVALID_ARGUMENT',
      `Plugin "${plugin.name}" is already registered with version ${known.version}; cannot also register ${plugin.version}.`,
      { details: { plugin: plugin.name } },
    );
  }
  for (const definition of plugin.operations) {
    const existing = operations.get(definition.op);
    if (existing) {
      throw new PdfBastionError(
        'INVALID_ARGUMENT',
        `Operation "${definition.op}" is already implemented by "${existing.plugin.name}"; "${plugin.name}" cannot replace it.`,
        { details: { op: definition.op, plugin: plugin.name, registeredBy: existing.plugin.name } },
      );
    }
  }
  plugins.set(plugin.name, plugin);
  for (const definition of plugin.operations) operations.set(definition.op, { definition, plugin });
  converters.push(...(plugin.images ?? []));
  for (const [id, loader] of Object.entries(plugin.engines ?? {}) as [
    EngineId,
    () => Promise<EngineAdapter>,
  ][]) {
    if (!engineLoaders.has(id)) engineLoaders.set(id, loader);
  }
}

/**
 * Register plugins. Registering the same plugin (name and version) again is a no-op; a plugin
 * that implements an operation another plugin already implements throws `INVALID_ARGUMENT`, and so
 * does an official plugin whose version is not the one of `@pdfbastion/core`.
 *
 * @public
 */
export function use(...list: readonly PdfBastionPlugin[]): void {
  for (const plugin of list) {
    checkVersion(plugin);
    if (!isPlugin(plugin)) {
      throw new PdfBastionError('INVALID_ARGUMENT', 'use() expects PDF Bastion plugins.');
    }
  }
  for (const plugin of list) register(plugin);
}

/** What the registered plugins bring to read other picture formats. @internal */
export function imageConverters(): readonly ImageConverter[] {
  return converters;
}

/** @internal */
export function getOperation(op: string): OperationDefinition {
  const found = operations.get(op);
  if (found) return found.definition;
  const hint = PACKAGE_HINTS[op];
  throw new PdfBastionError(
    'UNSUPPORTED_OPERATION',
    hint
      ? `Operation "${op}" is provided by ${hint}: install it and call use() with its plugin${op === 'ocr' ? '' : ', or use the all-in-one "pdfbastion" package'}.`
      : `Operation "${op}" is not available: no registered plugin implements it.`,
    { details: hint ? { op, package: hint } : { op } },
  );
}

/** @internal */
const finishes = new WeakMap<OperationDefinition, OperationDefinition>();

/** The finishing phase of an operation, loaded once like an implementation. @internal */
export function loadFinish(
  definition: OperationDefinition,
  finish: NonNullable<OperationDefinition['finish']>,
): Promise<OperationImplementation> {
  let phase = finishes.get(definition);
  if (!phase) {
    phase = { ...definition, engine: finish.engine, load: finish.load };
    finishes.set(definition, phase);
  }
  return loadImplementation(phase);
}

/** @internal */
export function loadImplementation(
  definition: OperationDefinition,
): Promise<OperationImplementation> {
  let pending = implementations.get(definition);
  if (!pending) {
    pending = definition.load().catch((cause: unknown) => {
      implementations.delete(definition);
      throw new PdfBastionError('ENGINE_LOAD_FAILED', `Cannot load operation "${definition.op}".`, {
        details: { op: definition.op },
        cause,
      });
    });
    implementations.set(definition, pending);
  }
  return pending;
}

/** @internal */
export function loadEngine(id: EngineId): Promise<EngineAdapter> {
  let pending = engines.get(id);
  if (!pending) {
    const loader = engineLoaders.get(id);
    if (!loader) {
      return Promise.reject(
        new PdfBastionError(
          'UNSUPPORTED_OPERATION',
          `No registered plugin provides the "${id}" engine.`,
          {
            details: { engine: id },
          },
        ),
      );
    }
    pending = loader().catch((cause: unknown) => {
      engines.delete(id);
      throw new PdfBastionError('ENGINE_LOAD_FAILED', `Cannot load the "${id}" engine.`, {
        details: { engine: id },
        cause,
      });
    });
    engines.set(id, pending);
  }
  return pending;
}

/** Whether an operation is implemented by `@pdfbastion/core` itself (available in workers). @internal */
export function isBuiltIn(definition: OperationDefinition): boolean {
  return corePlugin.operations.includes(definition);
}

/** Operations that return several documents and must be the last step (`pdfs` output). @internal */
export const MULTI_OUTPUT_OPS: ReadonlySet<OpName> = new Set<OpName>(['split']);

/**
 * Operations that run on whichever engine holds the document (ADR 0002: `unlock`): the executor
 * never switches engines for them. @internal
 */
export const CURRENT_ENGINE_OPS: ReadonlySet<OpName> = new Set<OpName>(['unlock']);

/** Operations that start a pipeline from other files instead of a PDF (first step only). @internal */
export const SOURCE_OPS: ReadonlySet<OpName> = new Set<OpName>([
  'fromImages',
  'fromText',
  'fromMarkdown',
  'fromSVG',
]);

register(corePlugin);
