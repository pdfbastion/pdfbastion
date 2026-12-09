/**
 * The `text` output (`toText()`): the text of the selected pages, read with PDFium. Loaded on
 * first use.
 */
import type { EngineAdapter } from '../api/plugin.ts';
import type { TextRun } from '../api/results.ts';
import { PdfBastionError } from '../errors.ts';
import type { PdfiumDocument } from '../engines/pdfium/adapter.ts';
import { pageRuns, pageText } from '../engines/pdfium/text.ts';
import type { TextOptions } from './execute.ts';
import { resolvePages } from './pages.ts';

/** Separates pages in plain text, as `pdftotext` does: a form feed. */
export const PAGE_SEPARATOR = '\f';

/**
 * Plain text (pages separated by a form feed, `\f`) or text runs with their boxes.
 *
 * @internal
 */
export function extractText(
  engine: EngineAdapter,
  doc: unknown,
  options: TextOptions,
  check: () => void,
): Promise<string | TextRun[]> {
  if (engine.id !== 'pdfium') {
    return Promise.reject(
      new PdfBastionError('INTERNAL', `The "${engine.id}" engine cannot read text.`),
    );
  }
  const pdfiumDoc = doc as PdfiumDocument;
  const indexes = [...new Set(resolvePages(options.pages ?? 'all', engine.pageCount(doc)))].sort(
    (a, b) => a - b,
  );
  if (options.withPositions === true) {
    const runs: TextRun[] = [];
    for (const index of indexes) {
      check();
      runs.push(...pageRuns(pdfiumDoc, index, index + 1));
    }
    return Promise.resolve(runs);
  }
  const pages: string[] = [];
  for (const index of indexes) {
    check();
    pages.push(pageText(pdfiumDoc, index));
  }
  return Promise.resolve(pages.join(PAGE_SEPARATOR));
}
