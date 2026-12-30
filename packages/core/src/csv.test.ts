import { describe, expect, it } from 'vitest';

import { tableToCSV } from './index.ts';

const csv = (row: readonly string[], options?: Parameters<typeof tableToCSV>[1]): string =>
  tableToCSV({ rows: [row] }, options).slice(0, -2);

describe('tableToCSV', () => {
  it('writes rows, and quotes only what needs it', () => {
    const rows = [
      ['Item', 'Price'],
      ['Paper, white', '1 234,50'],
      ['Pen "fine"', ''],
      ['two\nlines', ' spaces '],
    ];
    expect(tableToCSV({ rows })).toBe(
      'Item,Price\r\n"Paper, white","1 234,50"\r\n"Pen ""fine""",\r\n"two\nlines"," spaces "\r\n',
    );
    expect(tableToCSV({ rows: [] })).toBe('');
  });

  it('takes other separators', () => {
    const row = ['a,b', 'c;d', 'e\tf'];
    expect(csv(row, { separator: ';' })).toBe('a,b;"c;d";e\tf');
    expect(csv(row, { separator: '\t' })).toBe('a,b\tc;d\t"e\tf"');
    for (const separator of ['', '"', '\n', ';;']) {
      expect(() => csv(row, { separator: separator as ',' })).toThrow(/separator must be/);
    }
  });

  it.each([
    '=1+1',
    '+1+1',
    '-1+1',
    '@SUM(A1)',
    ' =1+1',
    '\t=1+1',
    '\uff1d1+1',
    "=cmd|' /C calc'!A0",
    '-2+3+cmd|x!A0',
    '+A1',
    '-1(A1)',
  ])('neutralizes a formula: %j', (cell) => {
    expect(csv([cell], { separator: ';' })).toBe(`'${cell}`);
    expect(csv([cell], { separator: ';', keepFormulas: true }).replace(/^"|"$/g, '')).toBe(cell);
  });

  it.each(['-12.50', '- 1 234,50 €', '+33 6 12 34', '-$5', '-3%', '-', 'a=b', '1-2', ''])(
    'leaves numbers and texts as they are: %j',
    (cell) => {
      expect(csv([cell], { separator: ';' })).toBe(cell);
    },
  );
});
