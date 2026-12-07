/**
 * Finds and removes document JavaScript (spec §4.10): open actions, additional actions,
 * document-level scripts, link and widget actions.
 */
import type { PDFContext, PDFDict, PDFDocument, PDFObject } from '@cantoo/pdf-lib';

import { arrayOf, dictOf, name, nameOf, walkFields } from './objects.ts';

function isJavaScriptAction(context: PDFContext, value: PDFObject | undefined, depth = 0): boolean {
  const action = dictOf(context, value);
  if (!action || depth > 16) return false;
  if (nameOf(context, action.get(name('S'))) === 'JavaScript' || action.has(name('JS')))
    return true;
  const next = action.get(name('Next'));
  const nextArray = arrayOf(context, next);
  if (nextArray) {
    for (let i = 0; i < nextArray.size(); i += 1) {
      if (isJavaScriptAction(context, nextArray.get(i), depth + 1)) return true;
    }
    return false;
  }
  return next !== undefined && isJavaScriptAction(context, next, depth + 1);
}

function hasActionsWithJavaScript(context: PDFContext, aa: PDFObject | undefined): boolean {
  const dict = dictOf(context, aa);
  if (!dict) return false;
  return dict.values().some((v) => isJavaScriptAction(context, v));
}

/**
 * Returns whether the document contains JavaScript; removes it when `remove` is true.
 *
 * @internal
 */
export function scanJavaScript(pdf: PDFDocument, remove: boolean): boolean {
  const context = pdf.context;
  let found = false;
  const handle = (
    holder: PDFDict,
    key: string,
    test: (value: PDFObject | undefined) => boolean,
  ): void => {
    if (test(holder.get(name(key)))) {
      found = true;
      if (remove) holder.delete(name(key));
    }
  };
  const action = (v: PDFObject | undefined): boolean => isJavaScriptAction(context, v);
  const additional = (v: PDFObject | undefined): boolean => hasActionsWithJavaScript(context, v);

  const catalog = pdf.catalog;
  handle(catalog, 'OpenAction', action);
  handle(catalog, 'AA', additional);
  const names = dictOf(context, catalog.get(name('Names')));
  if (names?.has(name('JavaScript'))) {
    found = true;
    if (remove) names.delete(name('JavaScript'));
  }
  for (const page of pdf.getPages()) {
    handle(page.node, 'AA', additional);
    const annots = arrayOf(context, page.node.get(name('Annots')));
    if (!annots) continue;
    for (let i = 0; i < annots.size(); i += 1) {
      const annot = dictOf(context, annots.get(i));
      if (!annot) continue;
      handle(annot, 'A', action);
      handle(annot, 'AA', additional);
    }
  }
  const acroForm = dictOf(context, catalog.get(name('AcroForm')));
  walkFields(context, arrayOf(context, acroForm?.get(name('Fields'))), (node) => {
    handle(node, 'A', action);
    handle(node, 'AA', additional);
  });
  return found;
}
