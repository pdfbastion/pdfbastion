/**
 * A page's annotations as listed in its `/Annots` array, with their library type names and ids.
 * Shared by the annotate plugin and `openDocument().annotations`.
 */
import { type PDFArray, PDFDict, PDFName, type PDFPage, PDFRef } from '@cantoo/pdf-lib';

/** An annotation of a page, as listed in its `/Annots` array. @internal */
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

/**
 * Library type name of an annotation subtype (`/Text` → `note`, `/FreeText` → `freeText`).
 *
 * @internal
 */
export function typeName(subtype: string): string {
  return TYPE_NAMES[subtype] ?? subtype.charAt(0).toLowerCase() + subtype.slice(1);
}

/**
 * Id of an annotation: `<object number>-<generation>` for an annotation stored as an object of
 * its own (most), `p<page>-<index>` for one stored inside the page's `/Annots` array. Ids are
 * those of the document as it is at that step.
 *
 * @internal
 */
export function annotationId(entry: PDFRef | PDFDict, page: number, index: number): string {
  return entry instanceof PDFRef
    ? `${entry.objectNumber}-${entry.generationNumber}`
    : `p${page}-${index}`;
}

/** The page's annotations, in `/Annots` order. `page` is 1-based (for ids). @internal */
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

/**
 * The page's `/Annots` array, created when missing. Not `page.node.addAnnot()` of pdf-lib, which
 * also rewrites the content of the page: in a signed file, Adobe Acrobat takes that for a change of
 * the document, and calls the signature invalid.
 *
 * @internal
 */
export function annotsOf(page: PDFPage): PDFArray {
  const existing = page.node.Annots();
  if (existing) return existing;
  const annots = page.doc.context.obj([]);
  page.node.set(PDFName.of('Annots'), annots);
  return annots;
}
