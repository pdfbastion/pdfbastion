/**
 * Public types of `compare()`.
 */
import type { OutputFile, PageNumber, PageSelection, Rect, RunOptions } from '@pdfbastion/core';

/** @public */
export interface CompareOptions extends RunOptions {
  /** Pages to compare, in both documents. Default all. */
  readonly pages?: PageSelection;
  /** Resolution the pages are drawn at. Default 96. */
  readonly dpi?: number;
  /** Color distance, 0 to 1, up to which two pixels count as equal. Default 0.1. */
  readonly threshold?: number;
  /** What to compare. Default `['visual', 'text']`. */
  readonly modes?: readonly ('visual' | 'text')[];
  /**
   * Give a PNG of each page that looks different, with what was removed in red and what was added
   * in blue. Default `true`; needs the `'visual'` mode.
   */
  readonly images?: boolean;
}

/** Words added or removed on a page. @public */
export interface TextChange {
  readonly type: 'insert' | 'delete';
  readonly text: string;
}

/** @public */
export interface PageComparison {
  /** Page in the first document; missing when the page was added. */
  readonly a?: PageNumber;
  /** Page in the second document; missing when the page was removed. */
  readonly b?: PageNumber;
  readonly status: 'same' | 'changed' | 'added' | 'removed';
  /** Share of differing pixels, 0 to 1. Only for a pair of pages, in the `'visual'` mode. */
  readonly visualDiff?: number;
  /** Changed areas, in points from the top-left corner of page `b`. With `visualDiff`. */
  readonly regions?: readonly Rect[];
  /** Changed words, in reading order. Only for a pair of pages, in the `'text'` mode. */
  readonly textChanges?: readonly TextChange[];
  readonly image?: OutputFile;
}

/** @public */
export interface CompareResult {
  /**
   * Every page is the same, in the compared pages and modes. Metadata, attachments and other
   * things not drawn on the pages are not compared.
   */
  readonly identical: boolean;
  /** In reading order; removed pages come where they were. */
  readonly pages: readonly PageComparison[];
}
