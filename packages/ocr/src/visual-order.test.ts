import { describe, expect, it } from 'vitest';

import { visualOrder } from './visual-order.ts';

describe('visualOrder', () => {
  it.each([
    ['contrat', 'contrat'],
    ['2 500,00', '2 500,00'],
    ['عقد', 'دقع'],
    ['שלום.', '.םולש'],
    // Numbers and Latin words inside keep their own direction.
    ['رقم417', '417مقر'],
    ['ב-14/03/2026', '14/03/2026-ב'],
  ])('%s', (word, drawn) => {
    expect(visualOrder(word)).toBe(drawn);
  });
});
