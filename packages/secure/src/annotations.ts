/**
 * Removing annotations, with their popups, and the form fields whose widgets go with them.
 */
import type { PDFArray, PDFDict, PDFDocument, PDFObject } from '@cantoo/pdf-lib';
import { arrayOf, dictOf, name, nameOf } from '@pdfbastion/core/internal/pdf-lib';

/**
 * Removes the annotations `drop` selects from every page, with their popups, and the widgets among
 * them from the form; `fields` are removed from the form too. A field left without widgets goes.
 * Returns how many annotations were removed.
 */
export function removeAnnotations(
  pdf: PDFDocument,
  drop: (annot: PDFDict) => boolean,
  removedFields: ReadonlySet<PDFDict> = new Set(),
): number {
  const context = pdf.context;
  const removed = new Set<PDFDict>();
  for (const page of pdf.getPages()) {
    const annots = arrayOf(context, page.node.get(name('Annots')));
    if (!annots) continue;
    const kept: PDFObject[] = [];
    const entries = annots.asArray();
    for (const entry of entries) {
      const annot = dictOf(context, entry);
      if (annot && drop(annot)) removed.add(annot);
    }
    for (const entry of entries) {
      const annot = dictOf(context, entry);
      if (!annot) continue;
      // A popup goes with the annotation it belongs to.
      const parent = dictOf(context, annot.get(name('Parent')));
      if (removed.has(annot)) continue;
      if (
        nameOf(context, annot.get(name('Subtype'))) === 'Popup' &&
        parent &&
        removed.has(parent)
      ) {
        removed.add(annot);
        continue;
      }
      kept.push(entry);
    }
    if (kept.length !== entries.length) page.node.set(name('Annots'), context.obj(kept));
  }
  if (removed.size === 0 && removedFields.size === 0) return 0;
  const acroForm = dictOf(context, pdf.catalog.get(name('AcroForm')));
  const prune = (array: PDFArray | undefined, depth: number): PDFArray | undefined => {
    if (!array || depth > 64) return array;
    const kept: PDFObject[] = [];
    for (const entry of array.asArray()) {
      const node = dictOf(context, entry);
      if (!node || removed.has(node) || removedFields.has(node)) continue;
      const kids = arrayOf(context, node.get(name('Kids')));
      if (kids) {
        const left = prune(kids, depth + 1);
        if (!left || left.size() === 0) continue;
        node.set(name('Kids'), left);
      }
      kept.push(entry);
    }
    return context.obj(kept);
  };
  const fields = prune(arrayOf(context, acroForm?.get(name('Fields'))), 0);
  if (acroForm && fields) acroForm.set(name('Fields'), fields);
  return removed.size;
}
