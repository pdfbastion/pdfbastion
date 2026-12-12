/**
 * Bookmarks (document outline) and destinations: read, copy between documents, prune.
 */
import {
  PDFArray,
  PDFDict,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFRef,
  PDFString,
  type PDFContext,
  type PDFDocument,
  type PDFObject,
  type PDFObjectCopier,
} from '@cantoo/pdf-lib';

import { arrayOf, dictOf, name, nameOf, nameTreeEntries, resolve, textOf } from './objects.ts';

const MAX_ITEMS = 100_000;

/** Explicit destination array of a named destination, if any. */
function namedDestination(pdf: PDFDocument, key: string): PDFArray | undefined {
  const context = pdf.context;
  const fromValue = (value: PDFObject | undefined): PDFArray | undefined => {
    const resolved = resolve(context, value);
    if (resolved instanceof PDFArray) return resolved;
    if (resolved instanceof PDFDict) return arrayOf(context, resolved.get(name('D')));
    return undefined;
  };
  const dests = dictOf(context, pdf.catalog.get(name('Dests')));
  const direct = dests?.get(name(key));
  if (direct) return fromValue(direct);
  const names = dictOf(context, pdf.catalog.get(name('Names')));
  const entry = nameTreeEntries(context, names?.get(name('Dests'))).find(([k]) => k === key);
  return entry ? fromValue(entry[1]) : undefined;
}

function destinationName(context: PDFContext, value: PDFObject | undefined): string | undefined {
  const resolved = resolve(context, value);
  if (resolved instanceof PDFName) return resolved.decodeText();
  if (resolved instanceof PDFString || resolved instanceof PDFHexString)
    return resolved.decodeText();
  return undefined;
}

/** Destination (explicit array) of an outline item or link annotation. */
function targetArray(pdf: PDFDocument, holder: PDFDict): PDFArray | undefined {
  const context = pdf.context;
  let dest = holder.get(name('Dest'));
  if (dest === undefined) {
    const action = dictOf(context, holder.get(name('A')));
    if (!action || nameOf(context, action.get(name('S'))) !== 'GoTo') return undefined;
    dest = action.get(name('D'));
  }
  const explicit = arrayOf(context, dest);
  if (explicit) return explicit;
  const key = destinationName(context, dest);
  return key === undefined ? undefined : namedDestination(pdf, key);
}

/** Page reference a bookmark or link points to inside the document, if any. @internal */
export function targetPage(pdf: PDFDocument, holder: PDFDict): PDFRef | undefined {
  const page = targetArray(pdf, holder)?.get(0);
  return page instanceof PDFRef ? page : undefined;
}

/** Whether a bookmark or link points inside the document (vs. a URI, another file…). @internal */
export function hasInternalTarget(pdf: PDFDocument, holder: PDFDict): boolean {
  if (holder.has(name('Dest'))) return true;
  const action = dictOf(pdf.context, holder.get(name('A')));
  return action !== undefined && nameOf(pdf.context, action.get(name('S'))) === 'GoTo';
}

function children(context: PDFContext, parent: PDFDict): { ref: PDFRef; dict: PDFDict }[] {
  const out: { ref: PDFRef; dict: PDFDict }[] = [];
  const seen = new Set<string>();
  let current = parent.get(name('First'));
  while (current instanceof PDFRef && !seen.has(current.toString()) && out.length < MAX_ITEMS) {
    seen.add(current.toString());
    const dict = context.lookup(current);
    if (!(dict instanceof PDFDict)) break;
    out.push({ ref: current, dict });
    current = dict.get(name('Next'));
  }
  return out;
}

/** @internal */
export interface OutlineEntry {
  readonly title: string;
  readonly level: number;
  /** 0-based page index, or undefined when the bookmark points nowhere in this document. */
  readonly pageIndex: number | undefined;
}

/** Bookmarks up to `maxLevel` (1 = top level), in document order. @internal */
export function readOutline(pdf: PDFDocument, maxLevel: number): OutlineEntry[] {
  const context = pdf.context;
  const root = dictOf(context, pdf.catalog.get(name('Outlines')));
  if (!root) return [];
  const pageIndex = new Map(pdf.getPages().map((p, i) => [p.ref.toString(), i]));
  const out: OutlineEntry[] = [];
  const visited = new Set<PDFDict>();
  const walk = (parent: PDFDict, level: number): void => {
    for (const { dict } of children(context, parent)) {
      if (visited.has(dict) || out.length >= MAX_ITEMS) continue;
      visited.add(dict);
      const page = targetPage(pdf, dict);
      out.push({
        title: textOf(context, dict.get(name('Title'))) ?? '',
        level,
        pageIndex: page ? pageIndex.get(page.toString()) : undefined,
      });
      if (level < maxLevel) walk(dict, level + 1);
    }
  };
  walk(root, 1);
  return out;
}

/** Replace named destinations by explicit ones (copied from `src`) in a copied outline. */
function explicitDestinations(
  dst: PDFDocument,
  src: PDFDocument,
  copier: PDFObjectCopier,
  root: PDFDict,
): void {
  const context = dst.context;
  const visited = new Set<PDFDict>();
  const fix = (holder: PDFDict, key: 'Dest' | 'D'): void => {
    const value = holder.get(name(key));
    const named = destinationName(context, value);
    if (named === undefined) return;
    const explicit = namedDestination(src, named);
    if (explicit) holder.set(name(key), copier.copy(explicit));
    else holder.delete(name(key));
  };
  const walk = (parent: PDFDict): void => {
    for (const { dict } of children(context, parent)) {
      if (visited.has(dict)) continue;
      visited.add(dict);
      fix(dict, 'Dest');
      const action = dictOf(context, dict.get(name('A')));
      if (action && nameOf(context, action.get(name('S'))) === 'GoTo') fix(action, 'D');
      walk(dict);
    }
  };
  walk(root);
}

/**
 * Copy the outline of `src` into `dst` (pages must have been copied with the same `copier`).
 * Returns the copied root, not yet attached to `dst`'s catalog.
 *
 * @internal
 */
export function copyOutline(
  dst: PDFDocument,
  src: PDFDocument,
  copier: PDFObjectCopier,
): PDFDict | undefined {
  const rootValue = src.catalog.get(name('Outlines'));
  if (!dictOf(src.context, rootValue)?.has(name('First'))) return undefined;
  const copied = dictOf(dst.context, copier.copy(rootValue as PDFObject));
  if (!copied) return undefined;
  explicitDestinations(dst, src, copier, copied);
  return copied;
}

function isClosed(item: PDFDict): boolean {
  const count = item.get(name('Count'));
  return item.has(name('Title')) && count instanceof PDFNumber && count.asNumber() < 0;
}

/** Descendants visible when `item` is open. */
function descendants(context: PDFContext, item: PDFDict): number {
  return children(context, item).reduce(
    (n, kid) => n + 1 + (isClosed(kid.dict) ? 0 : descendants(context, kid.dict)),
    0,
  );
}

function relink(
  context: PDFContext,
  parent: PDFDict,
  parentRef: PDFRef,
  kids: readonly { ref: PDFRef; dict: PDFDict }[],
): void {
  const closed = isClosed(parent);
  kids.forEach(({ dict }, i) => {
    dict.set(name('Parent'), parentRef);
    const prev = kids[i - 1];
    const next = kids[i + 1];
    if (prev) dict.set(name('Prev'), prev.ref);
    else dict.delete(name('Prev'));
    if (next) dict.set(name('Next'), next.ref);
    else dict.delete(name('Next'));
  });
  const first = kids[0];
  const last = kids.at(-1);
  if (first && last) {
    parent.set(name('First'), first.ref);
    parent.set(name('Last'), last.ref);
  } else {
    parent.delete(name('First'));
    parent.delete(name('Last'));
  }
  const total = descendants(context, parent);
  if (total === 0) parent.delete(name('Count'));
  else parent.set(name('Count'), PDFNumber.of(closed ? -total : total));
}

/**
 * Remove bookmarks that point to pages no longer in the document (and have no remaining
 * children). Bookmarks without an internal target (URIs, scripts) are kept.
 *
 * @internal
 */
export function pruneOutline(pdf: PDFDocument): void {
  const context = pdf.context;
  const rootValue = pdf.catalog.get(name('Outlines'));
  const root = dictOf(context, rootValue);
  if (!root) return;
  const pages = new Set(pdf.getPages().map((p) => p.ref.toString()));
  const visited = new Set<PDFDict>();
  const prune = (parent: PDFDict, parentRef: PDFRef): void => {
    const kept = children(context, parent).filter(({ ref, dict }) => {
      if (visited.has(dict)) return false;
      visited.add(dict);
      prune(dict, ref);
      const valid =
        !hasInternalTarget(pdf, dict) || pages.has(targetPage(pdf, dict)?.toString() ?? '');
      if (!valid) {
        dict.delete(name('Dest'));
        dict.delete(name('A'));
      }
      return valid || dict.has(name('First'));
    });
    relink(context, parent, parentRef, kept);
  };
  const rootRef = rootValue instanceof PDFRef ? rootValue : context.register(root);
  if (!(rootValue instanceof PDFRef)) pdf.catalog.set(name('Outlines'), rootRef);
  prune(root, rootRef);
  if (!root.has(name('First'))) pdf.catalog.delete(name('Outlines'));
}

/**
 * Point the bookmarks at the pages that replace their target (`replacements`: page reference →
 * new page), shown whole.
 *
 * @internal
 */
export function retargetOutline(pdf: PDFDocument, replacements: ReadonlyMap<string, PDFRef>): void {
  const context = pdf.context;
  const root = dictOf(context, pdf.catalog.get(name('Outlines')));
  const visited = new Set<PDFDict>();
  const walk = (parent: PDFDict): void => {
    for (const { dict } of children(context, parent)) {
      if (visited.has(dict)) continue;
      visited.add(dict);
      const page = replacements.get(targetPage(pdf, dict)?.toString() ?? '');
      if (page) {
        dict.delete(name('A'));
        dict.set(name('Dest'), context.obj([page, 'Fit']));
      }
      walk(dict);
    }
  };
  if (root) walk(root);
}

/** Attach a copied outline root as the outline of `dst` (replacing any). @internal */
export function setOutline(dst: PDFDocument, root: PDFDict): void {
  const ref = dst.context.register(root);
  for (const { dict } of children(dst.context, root)) dict.set(name('Parent'), ref);
  dst.catalog.set(name('Outlines'), ref);
}

/**
 * Append a copied outline under one new top-level bookmark of `dst`, titled `title` and
 * pointing at `firstPage`.
 *
 * @internal
 */
export function appendOutline(
  dst: PDFDocument,
  copiedRoot: PDFDict,
  title: string,
  firstPage: PDFRef,
): void {
  const context = dst.context;
  let rootValue = dst.catalog.get(name('Outlines'));
  let root = dictOf(context, rootValue);
  if (!root) {
    root = context.obj({ Type: 'Outlines' });
    rootValue = context.register(root);
    dst.catalog.set(name('Outlines'), rootValue);
  } else if (!(rootValue instanceof PDFRef)) {
    rootValue = context.register(root);
    dst.catalog.set(name('Outlines'), rootValue);
  }
  const container = context.obj({});
  container.set(name('Title'), PDFHexString.fromText(title));
  container.set(name('Dest'), context.obj([firstPage, 'Fit']));
  const containerRef = context.register(container);
  const kids = children(context, copiedRoot);
  relink(context, container, containerRef, kids);
  const total = descendants(context, container);
  if (total > 0) container.set(name('Count'), PDFNumber.of(-total));
  const siblings = [...children(context, root), { ref: containerRef, dict: container }];
  relink(context, root, rootValue as PDFRef, siblings);
}
