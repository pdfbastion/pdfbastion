/**
 * Page selection resolution (ADR 0001 §5): 1-based numbers, negative from the end, ranges,
 * keywords and range strings such as `'1-3, 5, 8-last'`.
 */
import type { PageNumber, PageRange, PageSelection } from '../api/pages.ts';
import { PdfBastionError } from '../errors.ts';

function outOfRange(page: number, pageCount: number): PdfBastionError {
  return new PdfBastionError(
    'PAGE_OUT_OF_RANGE',
    `Page ${page} does not exist: the document has ${pageCount} page${pageCount === 1 ? '' : 's'} at this step.`,
    { details: { page, pageCount } },
  );
}

/** 1-based (or negative) page number → 0-based index. @internal */
export function pageIndex(page: PageNumber, pageCount: number): number {
  if (!Number.isInteger(page) || page === 0) {
    throw new PdfBastionError(
      'INVALID_ARGUMENT',
      `Invalid page number ${page}: pages start at 1.`,
      {
        details: { page },
      },
    );
  }
  const index = page > 0 ? page - 1 : pageCount + page;
  if (index < 0 || index >= pageCount) throw outOfRange(page, pageCount);
  return index;
}

/** A page range as validated from JSON (optional `to` may be explicitly undefined). */
type RangeLike = PageRange | { readonly from: PageNumber; readonly to?: PageNumber | undefined };

/** Page selection as given by the API or parsed from a recipe. @internal */
export type SelectionLike = PageSelection | readonly (PageNumber | RangeLike)[];

function rangeIndexes(range: RangeLike, pageCount: number): number[] {
  const from = pageIndex(range.from, pageCount);
  const to = range.to === undefined ? pageCount - 1 : pageIndex(range.to, pageCount);
  if (to < from) {
    throw new PdfBastionError('INVALID_ARGUMENT', `Empty page range ${range.from}-${range.to}.`, {
      details: { from: range.from, to: range.to },
    });
  }
  return Array.from({ length: to - from + 1 }, (_, i) => from + i);
}

const KEYWORDS = new Set(['all', 'odd', 'even', 'first', 'last']);

function keywordIndexes(keyword: string, pageCount: number): number[] {
  const all = Array.from({ length: pageCount }, (_, i) => i);
  switch (keyword) {
    case 'all':
      return all;
    case 'odd':
      return all.filter((i) => i % 2 === 0);
    case 'even':
      return all.filter((i) => i % 2 === 1);
    case 'first':
      return [0];
    default:
      return [pageCount - 1];
  }
}

function parseNumber(token: string, source: string): number {
  if (token === 'last') return -1;
  if (!/^-?\d+$/.test(token)) {
    throw new PdfBastionError('INVALID_ARGUMENT', `Invalid page range "${source}".`, {
      details: { selection: source },
    });
  }
  return Number(token);
}

function stringIndexes(selection: string, pageCount: number): number[] {
  const out: number[] = [];
  for (const raw of selection.split(',')) {
    const token = raw.trim().toLowerCase();
    if (token === '') continue;
    if (KEYWORDS.has(token)) {
      out.push(...keywordIndexes(token, pageCount));
      continue;
    }
    const range = /^(-?\d+|last)\s*-\s*(\d+|last)$/.exec(token);
    if (range?.[1] !== undefined && range[2] !== undefined && !/^-\d+$/.test(token)) {
      out.push(
        ...rangeIndexes(
          { from: parseNumber(range[1], selection), to: parseNumber(range[2], selection) },
          pageCount,
        ),
      );
      continue;
    }
    out.push(pageIndex(parseNumber(token, selection), pageCount));
  }
  if (out.length === 0) {
    throw new PdfBastionError(
      'INVALID_ARGUMENT',
      `Page selection "${selection}" selects no page.`,
      {
        details: { selection },
      },
    );
  }
  return out;
}

/**
 * Resolve a selection to **sorted, unique, 0-based** page indexes.
 *
 * @internal
 */
export function resolvePages(selection: SelectionLike, pageCount: number): number[] {
  let indexes: number[];
  if (typeof selection === 'string') {
    indexes = KEYWORDS.has(selection)
      ? keywordIndexes(selection, pageCount)
      : stringIndexes(selection, pageCount);
  } else {
    indexes = selection.flatMap((item) =>
      typeof item === 'number' ? [pageIndex(item, pageCount)] : rangeIndexes(item, pageCount),
    );
    if (indexes.length === 0) {
      throw new PdfBastionError('INVALID_ARGUMENT', 'Empty page selection.');
    }
  }
  return [...new Set(indexes)].sort((a, b) => a - b);
}
