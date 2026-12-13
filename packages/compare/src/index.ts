/**
 * PDF Bastion: compare two PDFs. `compare()` is a function, not a plugin: it needs no `use()`.
 *
 * @packageDocumentation
 */
import type { PdfSource } from '@pdfbastion/core';
import { checkOptions, RUN_OPTIONS } from '@pdfbastion/core/internal';

import type { CompareOptions, CompareResult } from './types.ts';

export type { CompareOptions, CompareResult, PageComparison, TextChange } from './types.ts';

/**
 * Compare two versions of a PDF, page by page: the areas that look different, with a picture of
 * the changes, and the words added or removed.
 *
 * Pages are paired in order. When the documents have different numbers of pages, their text tells
 * which pages were added or removed. Neither file is changed, and nothing leaves the device.
 *
 * @example
 * ```ts
 * const { identical, pages } = await compare(before, after);
 * for (const page of pages) {
 *   if (page.status === 'changed') console.log(page.b, page.textChanges);
 * }
 * ```
 *
 * @param a - The first version, or `{ input, password }`.
 * @param b - The second version, or `{ input, password }`.
 * @public
 */
export async function compare(
  a: PdfSource,
  b: PdfSource,
  options: CompareOptions = {},
): Promise<CompareResult> {
  const known = ['pages', 'dpi', 'threshold', 'modes', 'images', ...RUN_OPTIONS];
  checkOptions('compare()', options, known);
  const { run } = await import('./run.ts');
  return run(a, b, options);
}
