/**
 * Layers (optional content, ISO 32000-1 §8.11): reading them, changing what shows by default, and
 * keeping them when pages are copied between documents.
 */
import {
  PDFArray,
  type PDFDict,
  type PDFDocument,
  type PDFObject,
  type PDFObjectCopier,
  PDFRef,
} from '@cantoo/pdf-lib';

import type { Layer } from '../../api/document.ts';
import { PdfBastionError } from '../../errors.ts';
import { arrayOf, dictOf, name, nameOf, textOf } from './objects.ts';
import type { WarningCode } from '../../warnings.ts';

/** Deepest layer tree followed. */
const MAX_DEPTH = 32;

function refsOf(array: PDFArray | undefined): PDFRef[] {
  return (array?.asArray() ?? []).filter((entry) => entry instanceof PDFRef);
}

/**
 * Appends to the array under `key`. The array is written anew: files often share one array
 * between several keys.
 */
function append(pdf: PDFDocument, dict: PDFDict, key: string, entries: readonly PDFObject[]): void {
  if (entries.length === 0) return;
  const existing = arrayOf(pdf.context, dict.get(name(key)))?.asArray() ?? [];
  dict.set(name(key), pdf.context.obj([...existing, ...entries]));
}

/**
 * Gives `dst` the layers used by what `copier` copied from `src`, shown or hidden by default as
 * in `src`, with their place in the layer list. Without this, a hidden layer becomes visible:
 * its state is in the document, not in the page.
 *
 * @internal
 */
export function importLayers(dst: PDFDocument, src: PDFDocument, copier: PDFObjectCopier): void {
  const from = src.context;
  const properties = dictOf(from, src.catalog.get(name('OCProperties')));
  if (!properties) return;
  // The copier does not say what it copied, and `copy()` would bring in the unused layers too.
  const copies = (copier as unknown as { traversedObjects: Map<PDFObject, PDFObject> })
    .traversedObjects;
  const copied = (entry: PDFObject): PDFRef | undefined => {
    const copy = entry instanceof PDFRef ? copies.get(entry) : undefined;
    return copy instanceof PDFRef ? copy : undefined;
  };
  const used = refsOf(arrayOf(from, properties.get(name('OCGs')))).filter(copied);
  if (used.length === 0) return;

  const config = dictOf(from, properties.get(name('D')));
  const list = (key: string): PDFArray | undefined => arrayOf(from, config?.get(name(key)));
  const copiedRefs = (array: PDFArray | undefined): PDFRef[] =>
    refsOf(array)
      .map(copied)
      .filter((ref) => ref !== undefined);

  const { context, catalog } = dst;
  let target = dictOf(context, catalog.get(name('OCProperties')));
  if (!target) {
    target = context.obj({});
    catalog.set(name('OCProperties'), target);
  }
  let targetConfig = dictOf(context, target.get(name('D')));
  if (!targetConfig) {
    targetConfig = context.obj({});
    target.set(name('D'), targetConfig);
  }
  const add = (key: string, entries: readonly PDFObject[]): void => {
    append(dst, targetConfig, key, entries);
  };

  append(dst, target, 'OCGs', copiedRefs(arrayOf(from, properties.get(name('OCGs')))));
  const isOff = (dict: PDFDict | undefined, ctx: typeof from): boolean =>
    nameOf(ctx, dict?.get(name('BaseState'))) === 'OFF';
  const exceptions = new Set(refsOf(list(isOff(config, from) ? 'ON' : 'OFF')));
  const targetOff = isOff(targetConfig, context);
  // Only the layers whose state is not the default one of `dst` are listed.
  const listed = used.filter((layer) => {
    const visible = exceptions.has(layer) === isOff(config, from);
    return visible === targetOff;
  });
  add(
    targetOff ? 'ON' : 'OFF',
    listed.map(copied).filter((ref) => ref !== undefined),
  );

  /** The layer tree without the layers left behind; their children move up one level. */
  const order = (array: PDFArray | undefined, depth: number): PDFObject[] => {
    const out: PDFObject[] = [];
    let parentKept = true;
    for (const entry of array?.asArray() ?? []) {
      const children = arrayOf(from, entry);
      if (children && depth < MAX_DEPTH) {
        const kept = order(children, depth + 1);
        if (!kept.some((kid) => kid instanceof PDFRef || kid instanceof PDFArray)) continue;
        if (parentKept) out.push(context.obj(kept));
        else out.push(...kept);
      } else if (entry instanceof PDFRef) {
        const ref = copied(entry);
        parentKept = ref !== undefined;
        if (ref) out.push(ref);
      } else if (!children) {
        // The label of a group: its first entry.
        out.push(copier.copy(entry));
      }
    }
    return out;
  };
  add('Order', order(list('Order'), 0));
  add('Locked', copiedRefs(list('Locked')));

  const radioGroups = (list('RBGroups')?.asArray() ?? [])
    .map((group) => copiedRefs(arrayOf(from, group)))
    .filter((group) => group.length > 1);
  add(
    'RBGroups',
    radioGroups.map((group) => context.obj(group)),
  );

  // Automatic states: layers shown only on screen, or only when printed.
  const automatic: PDFObject[] = [];
  for (const entry of list('AS')?.asArray() ?? []) {
    const usage = dictOf(from, entry);
    const layers = copiedRefs(arrayOf(from, usage?.get(name('OCGs'))));
    if (!usage || layers.length === 0) continue;
    const copy = context.obj({});
    for (const key of ['Event', 'Category']) {
      const value = usage.get(name(key));
      if (value) copy.set(name(key), copier.copy(value));
    }
    copy.set(name('OCGs'), context.obj(layers));
    automatic.push(copy);
  }
  add('AS', automatic);
}

/** The layer dictionaries of the document and its default configuration. */
interface LayerSet {
  readonly refs: readonly PDFRef[];
  readonly config: PDFDict | undefined;
}

function layerSet(pdf: PDFDocument): LayerSet | undefined {
  const { context } = pdf;
  const properties = dictOf(context, pdf.catalog.get(name('OCProperties')));
  if (!properties) return undefined;
  const refs = new Set(refsOf(arrayOf(context, properties.get(name('OCGs')))));
  return {
    refs: [...refs].filter((ref) => dictOf(context, ref)),
    config: dictOf(context, properties.get(name('D'))),
  };
}

/** `/Usage /View`, which holds the state of a layer on screen. */
function viewUsage(context: PDFDocument['context'], layer: PDFObject): PDFDict | undefined {
  const usage = dictOf(context, dictOf(context, layer)?.get(name('Usage')));
  return dictOf(context, usage?.get(name('View')));
}

/**
 * Whether each layer shows when the document is opened: the base state, the `ON` and `OFF`
 * exceptions, then the automatic states for viewing. `undefined` without layers.
 *
 * @internal
 */
export function layerStates(pdf: PDFDocument): Map<PDFRef, boolean> | undefined {
  const set = layerSet(pdf);
  if (!set) return undefined;
  const { context } = pdf;
  const { config } = set;
  const list = (key: string): PDFArray | undefined => arrayOf(context, config?.get(name(key)));
  const baseOff = nameOf(context, config?.get(name('BaseState'))) === 'OFF';
  const exceptions = new Set(refsOf(list(baseOff ? 'ON' : 'OFF')));
  const states = new Map(set.refs.map((ref) => [ref, exceptions.has(ref) === baseOff]));
  for (const entry of list('AS')?.asArray() ?? []) {
    const usage = dictOf(context, entry);
    const categories = arrayOf(context, usage?.get(name('Category')))?.asArray() ?? [];
    if (nameOf(context, usage?.get(name('Event'))) !== 'View') continue;
    if (!categories.some((category) => nameOf(context, category) === 'View')) continue;
    for (const ref of refsOf(arrayOf(context, usage?.get(name('OCGs'))))) {
      const state = nameOf(context, viewUsage(context, ref)?.get(name('ViewState')));
      if (states.has(ref) && state !== undefined) states.set(ref, state !== 'OFF');
    }
  }
  return states;
}

const layerId = (ref: PDFRef): string => `${ref.objectNumber}-${ref.generationNumber}`;

/** The layers in the order of the layer list, then the ones left out of it. @internal */
export function listLayers(pdf: PDFDocument): Layer[] {
  const states = layerStates(pdf);
  const set = layerSet(pdf);
  if (!states || !set) return [];
  const { context } = pdf;
  const titleOf = (ref: PDFRef): string =>
    textOf(context, dictOf(context, ref)?.get(name('Name'))) ?? '';
  const out = new Map<PDFRef, Layer>();
  const add = (ref: PDFRef, path: readonly string[]): void => {
    const visible = states.get(ref);
    if (visible === undefined || out.has(ref)) return;
    out.set(ref, { id: layerId(ref), name: titleOf(ref), visible, path });
  };
  const visit = (array: PDFArray | undefined, path: readonly string[], depth: number): void => {
    if (depth > MAX_DEPTH) return;
    // An array holds the children of the layer before it, or a group named by its first entry.
    let parent: string | undefined;
    let inside = path;
    (array?.asArray() ?? []).forEach((entry, index) => {
      const children = arrayOf(context, entry);
      if (children) {
        visit(children, parent === undefined ? inside : [...inside, parent], depth + 1);
        parent = undefined;
      } else if (entry instanceof PDFRef && states.has(entry)) {
        add(entry, inside);
        parent = titleOf(entry);
      } else {
        const label = index === 0 && depth > 0 ? textOf(context, entry) : undefined;
        if (label !== undefined) inside = [...path, label];
      }
    });
  };
  visit(arrayOf(context, set.config?.get(name('Order'))), [], 0);
  for (const ref of set.refs) add(ref, []);
  return [...out.values()];
}

/**
 * Changes the layers shown by default. Showing a layer hides the others of its radio groups, as
 * readers do.
 *
 * @internal
 */
export function setLayers(
  pdf: PDFDocument,
  options: {
    readonly show?: readonly string[] | undefined;
    readonly hide?: readonly string[] | undefined;
  },
  warn: (code: WarningCode, message: string) => void,
): void {
  const { context } = pdf;
  const layers = listLayers(pdf);
  const missing = new Set<string>();
  const find = (keys: readonly string[] = []): Set<string> => {
    const ids = new Set<string>();
    for (const key of new Set(keys)) {
      const found = layers.filter((layer) => layer.name === key || layer.id === key);
      if (found.length === 0) missing.add(key);
      for (const layer of found) ids.add(layer.id);
    }
    return ids;
  };
  const show = find(options.show);
  const hide = find(options.hide);
  const both = layers.filter((layer) => show.has(layer.id) && hide.has(layer.id));
  const same = options.show?.find((key) => options.hide?.includes(key));
  if (both[0] || same !== undefined) {
    throw new PdfBastionError(
      'INVALID_ARGUMENT',
      `setLayers() is asked to both show and hide the layer "${both[0]?.name ?? same ?? ''}".`,
      { details: { layers: both.length > 0 ? both.map((layer) => layer.id) : [same] } },
    );
  }
  if (missing.size > 0) {
    warn(
      'LAYER_NOT_FOUND',
      `The document has no layer ${[...missing].map((key) => `"${key}"`).join(', ')}.`,
    );
  }
  const states = layerStates(pdf);
  const properties = dictOf(context, pdf.catalog.get(name('OCProperties')));
  if (!states || !properties || show.size + hide.size === 0) return;
  let config = dictOf(context, properties.get(name('D')));
  if (!config) {
    config = context.obj({});
    properties.set(name('D'), config);
  }

  const changes = new Map<PDFRef, boolean>();
  for (const group of arrayOf(context, config.get(name('RBGroups')))?.asArray() ?? []) {
    const members = refsOf(arrayOf(context, group));
    if (!members.some((ref) => show.has(layerId(ref)))) continue;
    for (const ref of members) if (states.has(ref)) changes.set(ref, false);
  }
  for (const ref of states.keys()) {
    if (show.has(layerId(ref))) changes.set(ref, true);
    else if (hide.has(layerId(ref))) changes.set(ref, false);
  }

  const baseOff = nameOf(context, config.get(name('BaseState'))) === 'OFF';
  for (const [key, visible] of [
    ['ON', true],
    ['OFF', false],
  ] as const) {
    const kept = refsOf(arrayOf(context, config.get(name(key)))).filter((ref) => !changes.has(ref));
    const added = [...changes].filter(([, state]) => state === visible && visible === baseOff);
    const refs = [...kept, ...added.map(([ref]) => ref)];
    if (refs.length > 0) config.set(name(key), context.obj(refs));
    else config.delete(name(key));
  }
  // The state a layer gives itself on screen wins over the lists: keep both the same. The
  // dictionaries are written anew, since layers may share them.
  for (const [ref, visible] of changes) {
    const layer = dictOf(context, ref);
    const view = viewUsage(context, ref);
    const usage = dictOf(context, layer?.get(name('Usage')));
    if (!layer || !usage || !view?.has(name('ViewState'))) continue;
    const newView = view.clone(context);
    newView.set(name('ViewState'), name(visible ? 'ON' : 'OFF'));
    const newUsage = usage.clone(context);
    newUsage.set(name('View'), newView);
    layer.set(name('Usage'), newUsage);
  }
}
