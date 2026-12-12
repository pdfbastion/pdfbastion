/**
 * Page labels (ISO 32000-1 §12.4.2): the page numbers readers show, such as i, ii, 1, 2, A-1.
 * A document stores them as ranges of page positions, so they have to be written again when
 * pages move.
 */
import type { PDFDict } from '@cantoo/pdf-lib';
import { type PDFDocument, PDFHexString, PDFNumber, type PDFObject } from '@cantoo/pdf-lib';

import { arrayOf, dictOf, name, nameOf, numberOf, textOf } from './objects.ts';

/** The label of one page. @internal */
export interface PageLabel {
  /** `/S`: D, R, r, A or a. `undefined`: the prefix alone. */
  readonly style: string | undefined;
  readonly prefix: string;
  readonly number: number;
}

/** The label of a page that has none. @internal */
export const EMPTY_LABEL: PageLabel = { style: undefined, prefix: '', number: 1 };

/** 1, 2, 3…: what readers show without labels. @internal */
export function defaultLabels(count: number): PageLabel[] {
  return Array.from({ length: count }, (_, i) => ({ style: 'D', prefix: '', number: i + 1 }));
}

/** The label of each page, or `undefined` when the document has no labels. @internal */
export function readPageLabels(pdf: PDFDocument): PageLabel[] | undefined {
  const { context, catalog } = pdf;
  const root = dictOf(context, catalog.get(name('PageLabels')));
  if (!root) return undefined;
  const ranges = new Map<number, PDFDict>();
  const seen = new Set<PDFDict>();
  const visit = (value: PDFObject, depth: number): void => {
    const node = dictOf(context, value);
    if (!node || seen.has(node) || depth > 32) return;
    seen.add(node);
    const nums = arrayOf(context, node.get(name('Nums')));
    for (let i = 0; i + 1 < (nums?.size() ?? 0); i += 2) {
      const start = numberOf(context, nums?.get(i));
      const range = dictOf(context, nums?.get(i + 1));
      if (start !== undefined && range) ranges.set(start, range);
    }
    for (const kid of arrayOf(context, node.get(name('Kids')))?.asArray() ?? []) {
      visit(kid, depth + 1);
    }
  };
  visit(root, 0);

  let current: PageLabel = { style: 'D', prefix: '', number: 0 };
  return Array.from({ length: pdf.getPageCount() }, (_, index) => {
    const range = ranges.get(index);
    current = range
      ? {
          style: nameOf(context, range.get(name('S'))),
          prefix: textOf(context, range.get(name('P'))) ?? '',
          number: numberOf(context, range.get(name('St'))) ?? 1,
        }
      : { ...current, number: current.number + 1 };
    return current;
  });
}

/** Replaces the labels of the document, one per page. @internal */
export function writePageLabels(pdf: PDFDocument, labels: readonly PageLabel[]): void {
  const { context, catalog } = pdf;
  const nums: PDFObject[] = [];
  labels.forEach((label, index) => {
    const previous = labels[index - 1];
    const continues =
      previous?.style === label.style &&
      previous?.prefix === label.prefix &&
      (label.style === undefined || previous.number + 1 === label.number);
    if (previous && continues) return;
    const range = context.obj({});
    if (label.style !== undefined) {
      range.set(name('S'), name(label.style));
      if (label.number !== 1) range.set(name('St'), PDFNumber.of(label.number));
    }
    if (label.prefix !== '') range.set(name('P'), PDFHexString.fromText(label.prefix));
    nums.push(PDFNumber.of(index), range);
  });
  const root = context.obj({});
  root.set(name('Nums'), context.obj(nums));
  catalog.set(name('PageLabels'), root);
}
