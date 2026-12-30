/**
 * The `text` and `tables` outputs (`toText()`, `toMarkdown()`, `toTables()`): the text of the
 * selected pages, read with PDFium. Loaded on first use.
 */
import type { EngineAdapter } from '../api/plugin.ts';
import type { Table, TextRun } from '../api/results.ts';
import { PdfBastionError } from '../errors.ts';
import type { PdfiumDocument } from '../engines/pdfium/adapter.ts';
import { pageRuns, pageText } from '../engines/pdfium/text.ts';
import type { TablesOptions, TextOptions } from './execute.ts';
import { resolvePages } from './pages.ts';

/** Separates pages in plain text, as `pdftotext` does: a form feed. */
export const PAGE_SEPARATOR = '\f';

/** The document as PDFium's, and the pages to read, 0-based and in order. */
function readable(
  engine: EngineAdapter,
  doc: unknown,
  { pages = 'all' }: TablesOptions,
): { readonly pdfiumDoc: PdfiumDocument; readonly indexes: readonly number[] } {
  if (engine.id !== 'pdfium') {
    throw new PdfBastionError('INTERNAL', `The "${engine.id}" engine cannot read text.`);
  }
  const indexes = [...new Set(resolvePages(pages, engine.pageCount(doc)))].sort((a, b) => a - b);
  return { pdfiumDoc: doc as PdfiumDocument, indexes };
}

/** The tables found in the pages. @internal */
export async function extractTables(
  engine: EngineAdapter,
  doc: unknown,
  options: TablesOptions,
  check: () => void,
): Promise<Table[]> {
  const { pdfiumDoc, indexes } = readable(engine, doc, options);
  const { pagesToTables } = await import('../engines/pdfium/to-markdown/to-markdown.ts');
  return pagesToTables(pdfiumDoc, indexes, check);
}

/**
 * Plain text (pages separated by a form feed, `\f`) or text runs with their boxes.
 *
 * @internal
 */
export async function extractText(
  engine: EngineAdapter,
  doc: unknown,
  options: TextOptions,
  check: () => void,
): Promise<string | TextRun[]> {
  const { pdfiumDoc, indexes } = readable(engine, doc, options);
  if (options.format === 'markdown') {
    const { pagesToMarkdown } = await import('../engines/pdfium/to-markdown/to-markdown.ts');
    return pagesToMarkdown(pdfiumDoc, indexes, check);
  }
  if (options.withPositions === true) {
    const runs: TextRun[] = [];
    for (const index of indexes) {
      check();
      runs.push(...pageRuns(pdfiumDoc, index, index + 1));
    }
    return runs;
  }
  const pages: string[] = [];
  for (const index of indexes) {
    check();
    pages.push(pageText(pdfiumDoc, index));
  }
  return pages.join(PAGE_SEPARATOR);
}
