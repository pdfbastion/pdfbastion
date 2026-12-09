/**
 * Annotation helpers shared by `removeAnnotations` and `flattenAnnotations`: visibility, removal
 * with popups. Listing lives in core (`pageAnnotations`), which `openDocument` also uses.
 */
import type { PDFArray, PDFDict } from '@cantoo/pdf-lib';
import { PDFName, PDFNumber, type PDFPage, PDFRef } from '@cantoo/pdf-lib';
import type { PageAnnotation } from '@pdfbastion/core/internal/pdf-lib';

export { annotationId, pageAnnotations, typeName } from '@pdfbastion/core/internal/pdf-lib';
export type { PageAnnotation } from '@pdfbastion/core/internal/pdf-lib';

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
