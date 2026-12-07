import { describe, expect, it } from 'vitest';

import { isPdfBastionError } from '../errors.ts';
import { pageIndex, resolvePages } from './pages.ts';

function code(fn: () => unknown): string | undefined {
  try {
    fn();
  } catch (error) {
    return isPdfBastionError(error) ? error.code : 'not a PdfBastionError';
  }
  return undefined;
}

describe('pageIndex', () => {
  it('maps 1-based and negative numbers to 0-based indexes', () => {
    expect(pageIndex(1, 5)).toBe(0);
    expect(pageIndex(5, 5)).toBe(4);
    expect(pageIndex(-1, 5)).toBe(4);
    expect(pageIndex(-5, 5)).toBe(0);
  });

  it('rejects 0, fractions and pages out of range', () => {
    expect(code(() => pageIndex(0, 5))).toBe('INVALID_ARGUMENT');
    expect(code(() => pageIndex(1.5, 5))).toBe('INVALID_ARGUMENT');
    expect(code(() => pageIndex(6, 5))).toBe('PAGE_OUT_OF_RANGE');
    expect(code(() => pageIndex(-6, 5))).toBe('PAGE_OUT_OF_RANGE');
  });
});

describe('resolvePages', () => {
  it('resolves keywords', () => {
    expect(resolvePages('all', 4)).toEqual([0, 1, 2, 3]);
    expect(resolvePages('odd', 5)).toEqual([0, 2, 4]);
    expect(resolvePages('even', 5)).toEqual([1, 3]);
    expect(resolvePages('first', 5)).toEqual([0]);
    expect(resolvePages('last', 5)).toEqual([4]);
  });

  it('resolves arrays of numbers and ranges, sorted and unique', () => {
    expect(resolvePages([3, 1, { from: 2, to: 3 }, -1], 6)).toEqual([0, 1, 2, 5]);
    expect(resolvePages([{ from: 4 }], 6)).toEqual([3, 4, 5]);
  });

  it('resolves range strings', () => {
    expect(resolvePages('1-3, 5, 8-last', 10)).toEqual([0, 1, 2, 4, 7, 8, 9]);
    expect(resolvePages('-2-last', 10)).toEqual([8, 9]);
  });

  it('rejects empty and reversed selections', () => {
    expect(code(() => resolvePages([], 3))).toBe('INVALID_ARGUMENT');
    expect(code(() => resolvePages([{ from: 3, to: 1 }], 3))).toBe('INVALID_ARGUMENT');
    expect(code(() => resolvePages('1-9', 3))).toBe('PAGE_OUT_OF_RANGE');
  });
});
