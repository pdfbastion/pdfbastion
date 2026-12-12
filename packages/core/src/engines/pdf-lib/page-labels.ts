/**
 * Page labels (ISO 32000-1 §12.4.2): the page numbers readers show, such as i, ii, 1, 2, A-1.
 * A document stores them as ranges of page positions, so they have to be written again when
 * pages move.
 */
import {
  type PDFDict,
  type PDFDocument,
  PDFHexString,
  PDFNumber,
  type PDFObject,
} from '@cantoo/pdf-lib';

import { PdfBastionError } from '../../errors.ts';
import type { JsonPageLabelRange } from '../../operations/core-schemas.ts';
import { pageIndex } from '../../runtime/pages.ts';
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

const STYLES = {
  decimal: 'D',
  lowerRoman: 'r',
  upperRoman: 'R',
  lowerLetters: 'a',
  upperLetters: 'A',
  none: undefined,
} as const;

/**
 * Replaces the labels of the document; an empty list removes them.
 *
 * @internal
 */
export function setPageLabels(pdf: PDFDocument, ranges: readonly JsonPageLabelRange[]): void {
  if (ranges.length === 0) {
    pdf.catalog.delete(name('PageLabels'));
    return;
  }
  const count = pdf.getPageCount();
  const starts = new Map<number, JsonPageLabelRange>();
  for (const range of ranges) {
    const index = pageIndex(range.from, count);
    if (starts.has(index)) {
      throw new PdfBastionError(
        'INVALID_ARGUMENT',
        `setPageLabels() has two ranges starting at page ${index + 1}.`,
        { details: { page: index + 1 } },
      );
    }
    starts.set(index, range);
  }
  let current: PageLabel = { style: 'D', prefix: '', number: 0 };
  const labels = Array.from({ length: count }, (_, index) => {
    const range = starts.get(index);
    current = range
      ? {
          style: STYLES[range.style ?? 'decimal'],
          prefix: range.prefix ?? '',
          number: range.start ?? 1,
        }
      : { ...current, number: current.number + 1 };
    return current;
  });
  writePageLabels(pdf, labels);
}

const ROMAN = [
  [1000, 'm'],
  [900, 'cm'],
  [500, 'd'],
  [400, 'cd'],
  [100, 'c'],
  [90, 'xc'],
  [50, 'l'],
  [40, 'xl'],
  [10, 'x'],
  [9, 'ix'],
  [5, 'v'],
  [4, 'iv'],
  [1, 'i'],
] as const;

/** Above, Roman numerals and letters get too long to be of use: digits instead. */
const MAX_SPELLED = 10_000;

function numberText(value: number, style: string): string {
  if (style === 'D' || !Number.isInteger(value) || value < 1 || value > MAX_SPELLED) {
    return String(value);
  }
  let text = '';
  if (style === 'r' || style === 'R') {
    let rest = value;
    for (const [size, digits] of ROMAN) {
      text += digits.repeat(Math.floor(rest / size));
      rest %= size;
    }
  } else if (style === 'a' || style === 'A') {
    // a to z, then aa to zz, then aaa to zzz…
    const letter = String.fromCharCode(97 + ((value - 1) % 26));
    text = letter.repeat(Math.ceil(value / 26));
  } else {
    return String(value);
  }
  return style === 'R' || style === 'A' ? text.toUpperCase() : text;
}

/** The label of each page as readers show it. @internal */
export function pageLabelTexts(pdf: PDFDocument): string[] {
  const labels = readPageLabels(pdf) ?? defaultLabels(pdf.getPageCount());
  return labels.map(
    ({ style, prefix, number }) =>
      `${prefix}${style === undefined ? '' : numberText(number, style)}`,
  );
}
