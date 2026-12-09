/**
 * Reading a page's annotations: their type names, ids and popups. Shared by `removeAnnotations`
 * and `flattenAnnotations`.
 */
import type { PDFArray } from '@cantoo/pdf-lib';
import { PDFDict, PDFName, PDFNumber, type PDFPage, PDFRef } from '@cantoo/pdf-lib';

/** An annotation of a page, as listed in its `/Annots` array. */
export interface PageAnnotation {
  /** Position in `/Annots`. */
  readonly index: number;
  /** The `/Annots` entry: a reference, or the dictionary itself when stored inline. */
  readonly entry: PDFRef | PDFDict;
  readonly dict: PDFDict;
  readonly id: string;
  /** Library type name: `highlight`, `note`, `freeText`, `widget`, `link`… */
  readonly type: string;
}

/** PDF subtypes whose library name is not the subtype with a lowercase first letter. */
const TYPE_NAMES: Readonly<Record<string, string>> = { Text: 'note', StrikeOut: 'strikeout' };

/** Library type name of an annotation subtype (`/Text` → `note`, `/FreeText` → `freeText`). */
export function typeName(subtype: string): string {
  return TYPE_NAMES[subtype] ?? subtype.charAt(0).toLowerCase() + subtype.slice(1);
}

/**
 * Id of an annotation: `<object number>-<generation>` for an annotation stored as an object of
 * its own (most), `p<page>-<index>` for one stored inside the page's `/Annots` array. Ids are
 * those of the document as it is at that step.
 */
export function annotationId(entry: PDFRef | PDFDict, page: number, index: number): string {
  return entry instanceof PDFRef
    ? `${entry.objectNumber}-${entry.generationNumber}`
    : `p${page}-${index}`;
}

/** The page's annotations, in `/Annots` order. `page` is 1-based (for ids). */
export function pageAnnotations(page: PDFPage, pageNumber: number): PageAnnotation[] {
  const annots = page.node.Annots();
  if (!annots) return [];
  const list: PageAnnotation[] = [];
  for (let index = 0; index < annots.size(); index++) {
    const entry = annots.get(index);
    const dict = entry instanceof PDFRef ? page.doc.context.lookupMaybe(entry, PDFDict) : entry;
    if (!(dict instanceof PDFDict) || !(entry instanceof PDFRef || entry instanceof PDFDict)) {
      continue;
    }
    const subtype = dict.lookupMaybe(PDFName.of('Subtype'), PDFName);
    list.push({
      index,
      entry,
      dict,
      id: annotationId(entry, pageNumber, index),
      type: typeName(subtype?.decodeText() ?? 'Unknown'),
    });
  }
  return list;
}

const HIDDEN = 1 << 1;
const NO_VIEW = 1 << 5;

/** Whether viewers never show the annotation (`Hidden` or `NoView` flag). */
export function isHidden(dict: PDFDict): boolean {
  const flags = dict.lookupMaybe(PDFName.of('F'), PDFNumber)?.asNumber() ?? 0;
  return (flags & (HIDDEN | NO_VIEW)) !== 0;
}

/**
 * Remove annotations from the page, with the popups that belong to them (a popup shows its
 * parent's text and means nothing alone).
 */
export function removeFromPage(page: PDFPage, removed: readonly PageAnnotation[]): void {
  const annots = page.node.Annots();
  if (!annots || removed.length === 0) return;
  const drop = new Set(removed.map((annotation) => annotation.index));
  const popups = new Set<PDFRef>();
  for (const annotation of removed) {
    const popup = annotation.dict.get(PDFName.of('Popup'));
    if (popup instanceof PDFRef) popups.add(popup);
  }
  for (let index = 0; index < annots.size(); index++) {
    const entry = annots.get(index);
    if (entry instanceof PDFRef && popups.has(entry)) drop.add(index);
  }
  for (const index of [...drop].sort((a, b) => b - a)) annots.remove(index);
  if (annots.size() === 0) page.node.delete(PDFName.of('Annots'));
}

/** The page's `/Annots` array, created when missing. */
export function annotsOf(page: PDFPage): PDFArray {
  const existing = page.node.Annots();
  if (existing) return existing;
  const annots = page.doc.context.obj([]);
  page.node.set(PDFName.of('Annots'), annots);
  return annots;
}
