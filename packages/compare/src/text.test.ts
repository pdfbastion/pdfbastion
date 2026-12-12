import { describe, expect, it } from 'vitest';

import { diff, pairPages, textChanges } from './text.ts';

/** Apply a diff to `a`, taking the inserted items from `b`. */
function apply(a: readonly string[], b: readonly string[]): { result: string[]; edits: number } {
  const result: string[] = [];
  let [x, y, edits] = [0, 0, 0];
  for (const { type, count } of diff(a, b)) {
    if (type === 'equal') result.push(...a.slice(x, x + count));
    if (type === 'insert') result.push(...b.slice(y, y + count));
    if (type !== 'insert') x += count;
    if (type !== 'delete') y += count;
    if (type !== 'equal') edits += count;
  }
  expect([x, y]).toEqual([a.length, b.length]);
  return { result, edits };
}

/** Edits of the shortest diff, from the longest common subsequence. */
function shortest(a: readonly string[], b: readonly string[]): number {
  let row = new Array<number>(b.length + 1).fill(0);
  for (const item of a) {
    const next = [0];
    for (const [j, other] of b.entries()) {
      next.push(item === other ? (row[j] ?? 0) + 1 : Math.max(row[j + 1] ?? 0, next[j] ?? 0));
    }
    row = next;
  }
  return a.length + b.length - 2 * (row.at(-1) ?? 0);
}

describe('diff', () => {
  it('always gives b, with as few edits as possible', () => {
    // A fixed sequence of pseudo-random lists (linear congruential generator).
    let seed = 7;
    const random = (max: number): number => {
      seed = (seed * 1103515245 + 12345) % 2 ** 31;
      return Math.floor((seed / 2 ** 31) * max);
    };
    const list = (): string[] => Array.from({ length: random(14) }, () => 'abcd'[random(4)] ?? '');
    for (let i = 0; i < 2000; i += 1) {
      const [a, b] = [list(), list()];
      const { result, edits } = apply(a, b);
      expect(result).toEqual(b);
      expect(edits, `${a.join('')} → ${b.join('')}`).toBe(shortest(a, b));
    }
  });

  it('stays right and quick on long texts with nothing in common', () => {
    const a = Array.from({ length: 20_000 }, (_, i) => `a${i}`);
    const b = Array.from({ length: 20_000 }, (_, i) => `b${i}`);
    expect(apply(['same', ...a, 'end'], ['same', ...b, 'end']).result).toEqual([
      'same',
      ...b,
      'end',
    ]);
  });
});

describe('textChanges', () => {
  it('gives words, not letters, and ignores line breaks', () => {
    expect(
      textChanges('The price is\n100 euros per month.', 'The price is 250\neuros per  month.'),
    ).toEqual([
      { type: 'delete', text: '100' },
      { type: 'insert', text: '250' },
    ]);
    expect(textChanges('a b\nc', 'a\nb c')).toEqual([]);
  });

  it('keeps consecutive words together', () => {
    expect(textChanges('Paid on delivery.', 'Paid within thirty\ndays on delivery.')).toEqual([
      { type: 'insert', text: 'within thirty days' },
    ]);
  });

  it('compares accents by meaning and Chinese by character', () => {
    expect(textChanges('café', 'café')).toEqual([]);
    expect(textChanges('合同价格一百元', '合同价格三百元')).toEqual([
      { type: 'delete', text: '一' },
      { type: 'insert', text: '三' },
    ]);
  });

  it('handles empty pages', () => {
    expect(textChanges('', '')).toEqual([]);
    expect(textChanges('', 'New page')).toEqual([{ type: 'insert', text: 'New page' }]);
    expect(textChanges('Old page', '')).toEqual([{ type: 'delete', text: 'Old page' }]);
  });
});

describe('pairPages', () => {
  const [intro, terms, prices, end] = [
    'Introduction to the contract between the parties',
    'General terms that apply to every order placed',
    'Prices in euros without tax for each product',
    'Signatures of both parties and date',
  ];

  it('finds an added or removed page anywhere', () => {
    expect(pairPages([intro, prices], [intro, terms, prices])).toEqual([
      { a: 0, b: 0 },
      { b: 1 },
      { a: 1, b: 2 },
    ]);
    expect(pairPages([intro, terms, prices], [terms, prices])).toEqual([
      { a: 0 },
      { a: 1, b: 0 },
      { a: 2, b: 1 },
    ]);
  });

  it('pairs a page with its changed version next to an added one', () => {
    const changed = prices.replace('euros', 'dollars');
    expect(pairPages([intro, prices, end], [intro, terms, changed, end])).toEqual([
      { a: 0, b: 0 },
      { b: 1 },
      { a: 1, b: 2 },
      { a: 2, b: 3 },
    ]);
  });

  it('does not pair pages with nothing in common', () => {
    expect(pairPages(['alpha beta'], ['one two', 'three four'])).toEqual([
      { a: 0 },
      { b: 0 },
      { b: 1 },
    ]);
  });

  it('pairs pages without text in order', () => {
    expect(pairPages(['', ''], ['', '', ''])).toEqual([{ a: 0, b: 0 }, { a: 1, b: 1 }, { b: 2 }]);
  });

  it('stays quick on long documents that changed everywhere', () => {
    const pages = (count: number, word: string): string[] =>
      Array.from({ length: count }, (_, i) => `${word} ${i} ${word}${i}`);
    const pairs = pairPages(pages(3000, 'a'), pages(3001, 'b'));
    expect(pairs).toHaveLength(3001);
  });
});
