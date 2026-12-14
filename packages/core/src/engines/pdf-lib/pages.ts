/**
 * Copying pages between documents with their form fields, and cleaning up what removed pages
 * leave behind (form widgets, links, bookmarks, named destinations).
 */
import {
  PDFArray,
  PDFBool,
  PDFDict,
  PDFHexString,
  PDFObjectCopier,
  PDFPage,
  PDFPageLeaf,
  PDFRef,
  type PDFContext,
  type PDFDocument,
  type PDFObject,
} from '@cantoo/pdf-lib';

import { importLayers } from './layers.ts';
import { arrayOf, dictOf, name, nameOf, textOf, walkFields } from './objects.ts';
import { hasInternalTarget, pruneOutline, targetPage } from './outline.ts';
import type { WarningCode } from '../../warnings.ts';

type Warn = (code: WarningCode, message: string) => void;

const key = (ref: PDFObject): string => ref.toString();

function annotationRefs(context: PDFContext, pages: readonly PDFPage[]): Set<string> {
  const out = new Set<string>();
  for (const page of pages) {
    const annots = arrayOf(context, page.node.get(name('Annots')));
    if (!annots) continue;
    for (let i = 0; i < annots.size(); i += 1) {
      const entry = annots.get(i);
      if (entry instanceof PDFRef) out.add(key(entry));
    }
  }
  return out;
}

/**
 * Keep only the widgets in `widgets` under a field node. Returns whether anything is left.
 */
function pruneField(
  context: PDFContext,
  node: PDFDict,
  ref: PDFObject,
  widgets: ReadonlySet<string>,
  depth = 0,
): boolean {
  const kids = arrayOf(context, node.get(name('Kids')));
  if (!kids || depth > 64) return widgets.has(key(ref));
  const kept: PDFObject[] = [];
  for (let i = 0; i < kids.size(); i += 1) {
    const kidRef = kids.get(i);
    const kid = dictOf(context, kidRef);
    if (!kid) continue;
    const keep = kid.has(name('T'))
      ? pruneField(context, kid, kidRef, widgets, depth + 1)
      : widgets.has(key(kidRef));
    if (keep) kept.push(kidRef);
  }
  if (kept.length === kids.size()) return kept.length > 0;
  node.set(name('Kids'), context.obj(kept));
  return kept.length > 0;
}

function topLevelNames(context: PDFContext, fields: PDFArray | undefined): Set<string> {
  const out = new Set<string>();
  if (!fields) return out;
  for (let i = 0; i < fields.size(); i += 1) {
    const title = textOf(context, dictOf(context, fields.get(i))?.get(name('T')));
    if (title !== undefined) out.add(title);
  }
  return out;
}

/** Merge resource categories of `from` into `into` without overwriting existing names. */
function mergeResources(context: PDFContext, into: PDFDict, from: PDFDict): void {
  for (const [category, value] of from.entries()) {
    const source = dictOf(context, value);
    const target = dictOf(context, into.get(category));
    if (!source) continue;
    if (!target) {
      into.set(category, value);
      continue;
    }
    for (const [entry, resource] of source.entries())
      if (!target.has(entry)) target.set(entry, resource);
  }
}

/**
 * Copy pages `indices` of `src` into `dst` (not inserted yet), together with their layers and
 * the form fields whose widgets are on those pages. Clashing top-level field names are renamed
 * (`name_2`…).
 *
 * @internal
 */
export async function importPages(
  dst: PDFDocument,
  src: PDFDocument,
  indices: readonly number[],
  warn: Warn,
): Promise<{ pages: PDFPage[]; copier: PDFObjectCopier }> {
  await src.flush();
  const copier = PDFObjectCopier.for(src.context, dst.context);
  const srcPages = src.getPages();
  const selected = indices.map((i) => {
    const page = srcPages[i];
    if (!page) throw new RangeError(`Page index ${i} out of range`);
    return page;
  });
  const pages = selected.map((page) => {
    const ref = copier.copy(page.ref);
    const leaf = dst.context.lookup(ref);
    if (!(leaf instanceof PDFPageLeaf)) throw new TypeError('Copied page is not a page');
    return PDFPage.of(leaf, ref, dst);
  });
  importFields(dst, src, copier, selected, pages, warn);
  importLayers(dst, src, copier);
  return { pages, copier };
}

/** Copy the form fields that have a widget on the copied pages. */
function importFields(
  dst: PDFDocument,
  src: PDFDocument,
  copier: PDFObjectCopier,
  selected: readonly PDFPage[],
  pages: readonly PDFPage[],
  warn: Warn,
): void {
  const srcForm = dictOf(src.context, src.catalog.get(name('AcroForm')));
  const srcFields = arrayOf(src.context, srcForm?.get(name('Fields')));
  if (!srcForm || !srcFields || srcFields.size() === 0) return;

  const srcWidgets = annotationRefs(src.context, selected);
  const dstWidgets = annotationRefs(dst.context, pages);
  const wanted: PDFRef[] = [];
  for (let i = 0; i < srcFields.size(); i += 1) {
    const fieldRef = srcFields.get(i);
    if (!(fieldRef instanceof PDFRef)) continue;
    let used = false;
    walkFields(src.context, src.context.obj([fieldRef]), (node, ref, terminal) => {
      if (!terminal) return;
      const kids = arrayOf(src.context, node.get(name('Kids')));
      if (!kids) used ||= srcWidgets.has(key(ref));
      else for (let k = 0; k < kids.size(); k += 1) used ||= srcWidgets.has(key(kids.get(k)));
    });
    if (used) wanted.push(fieldRef);
  }
  if (wanted.length === 0) return;

  const dstForm = dst.catalog.getOrCreateAcroForm();
  const names = topLevelNames(dst.context, dstForm.Fields());
  for (const fieldRef of wanted) {
    const copiedRef = copier.copy(fieldRef);
    const copied = dictOf(dst.context, copiedRef);
    if (!copied || !pruneField(dst.context, copied, copiedRef, dstWidgets)) continue;
    const title = textOf(dst.context, copied.get(name('T')));
    if (title !== undefined && names.has(title)) {
      let n = 2;
      while (names.has(`${title}_${n}`)) n += 1;
      const renamed = `${title}_${n}`;
      copied.set(name('T'), PDFHexString.fromText(renamed));
      warn(
        'FORM_FIELD_RENAMED',
        `Form field "${title}" already exists and was renamed "${renamed}".`,
      );
      names.add(renamed);
    } else if (title !== undefined) {
      names.add(title);
    }
    dstForm.addField(copiedRef);
  }
  const dstFormDict = dstForm.dict;
  const da = srcForm.get(name('DA'));
  if (da && !dstFormDict.has(name('DA'))) dstFormDict.set(name('DA'), copier.copy(da));
  const srcResources = dictOf(
    dst.context,
    copier.copy(srcForm.get(name('DR')) ?? dst.context.obj({})),
  );
  if (srcResources && srcResources.entries().length > 0) {
    const dstResources = dictOf(dst.context, dstFormDict.get(name('DR')));
    if (dstResources) mergeResources(dst.context, dstResources, srcResources);
    else dstFormDict.set(name('DR'), srcResources);
  }
  if (srcForm.get(name('NeedAppearances')) === PDFBool.True) {
    dstFormDict.set(name('NeedAppearances'), PDFBool.True);
  }
}

/** Remove the named destinations (catalog `/Dests` and name tree) pointing to missing pages. */
function pruneNamedDestinations(pdf: PDFDocument, pages: ReadonlySet<string>): void {
  const context = pdf.context;
  const points = (value: PDFObject | undefined): boolean => {
    const resolved = dictOf(context, value);
    const dest = resolved ? arrayOf(context, resolved.get(name('D'))) : arrayOf(context, value);
    const page = dest?.get(0);
    return !(page instanceof PDFRef) || pages.has(key(page));
  };
  const dests = dictOf(context, pdf.catalog.get(name('Dests')));
  if (dests) for (const [k, v] of dests.entries()) if (!points(v)) dests.delete(k);
  const tree = dictOf(context, dictOf(context, pdf.catalog.get(name('Names')))?.get(name('Dests')));
  const seen = new Set<PDFDict>();
  const visit = (node: PDFDict | undefined, depth: number): void => {
    if (!node || seen.has(node) || depth > 32) return;
    seen.add(node);
    const names = arrayOf(context, node.get(name('Names')));
    if (names) {
      const kept: PDFObject[] = [];
      for (let i = 0; i + 1 < names.size(); i += 2) {
        if (points(names.get(i + 1))) kept.push(names.get(i), names.get(i + 1));
      }
      if (kept.length !== names.size()) node.set(name('Names'), context.obj(kept));
    }
    const kids = arrayOf(context, node.get(name('Kids')));
    if (kids)
      for (let i = 0; i < kids.size(); i += 1) visit(dictOf(context, kids.get(i)), depth + 1);
  };
  visit(tree, 0);
}

/**
 * After pages were removed: drop the form widgets, internal links, bookmarks and named
 * destinations that pointed to them, so the removed pages are no longer referenced (and are
 * not written).
 *
 * @internal
 */
export function dropRemovedPageReferences(pdf: PDFDocument): void {
  const context = pdf.context;
  const pages = pdf.getPages();
  const pageRefs = new Set(pages.map((p) => key(p.ref)));

  for (const page of pages) {
    const annots = arrayOf(context, page.node.get(name('Annots')));
    if (!annots) continue;
    const kept: PDFObject[] = [];
    for (let i = 0; i < annots.size(); i += 1) {
      const annot = dictOf(context, annots.get(i));
      const isLink = annot !== undefined && nameOf(context, annot.get(name('Subtype'))) === 'Link';
      if (
        isLink &&
        hasInternalTarget(pdf, annot) &&
        !pageRefs.has(key(targetPage(pdf, annot) ?? annots.get(i)))
      ) {
        continue;
      }
      kept.push(annots.get(i));
    }
    if (kept.length !== annots.size()) page.node.set(name('Annots'), context.obj(kept));
  }

  const form = dictOf(context, pdf.catalog.get(name('AcroForm')));
  const fields = arrayOf(context, form?.get(name('Fields')));
  if (form && fields) {
    const widgets = annotationRefs(context, pages);
    const kept: PDFObject[] = [];
    for (let i = 0; i < fields.size(); i += 1) {
      const ref = fields.get(i);
      const field = dictOf(context, ref);
      if (field && pruneField(context, field, ref, widgets)) kept.push(ref);
    }
    if (kept.length !== fields.size()) form.set(name('Fields'), context.obj(kept));
  }

  pruneOutline(pdf);
  pruneNamedDestinations(pdf, pageRefs);
}

/**
 * Delete every object no longer reachable from the trailer, so removed pages and replaced
 * objects are not written. Not used for incremental saves.
 *
 * @internal
 */
export function collectGarbage(pdf: PDFDocument): void {
  const context = pdf.context;
  const reachable = new Set<string>();
  const stack: PDFObject[] = [];
  const roots = [context.trailerInfo.Root, context.trailerInfo.Info, context.trailerInfo.Encrypt];
  for (const root of roots) if (root) stack.push(root);
  while (stack.length > 0) {
    const object = stack.pop();
    if (object === undefined) continue;
    if (object instanceof PDFRef) {
      const id = key(object);
      if (reachable.has(id)) continue;
      reachable.add(id);
      const target = context.lookup(object);
      if (target) stack.push(target);
    } else if (object instanceof PDFDict) {
      stack.push(...object.values());
    } else if (object instanceof PDFArray) {
      stack.push(...object.asArray());
    } else {
      const dict = (object as { dict?: unknown }).dict;
      if (dict instanceof PDFDict) stack.push(dict);
    }
  }
  for (const [ref] of context.enumerateIndirectObjects()) {
    if (!reachable.has(key(ref))) context.delete(ref);
  }
}
