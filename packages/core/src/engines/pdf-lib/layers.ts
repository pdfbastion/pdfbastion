/**
 * Layers (optional content, ISO 32000-1 §8.11) of pages copied between documents.
 */
import {
  PDFArray,
  type PDFDict,
  type PDFDocument,
  type PDFObject,
  type PDFObjectCopier,
  PDFRef,
} from '@cantoo/pdf-lib';

import { arrayOf, dictOf, name, nameOf } from './objects.ts';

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
