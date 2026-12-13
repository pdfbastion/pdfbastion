/**
 * `ocr`, first phase, on PDFium: choose the pages to read and read them. The second phase
 * (`text-layer.ts`, on pdf-lib) writes the words.
 */
import {
  type OperationContext,
  type OperationImplementation,
  PdfBastionError,
} from '@pdfbastion/core';
import { type OcrArgs, resolvePages } from '@pdfbastion/core/internal';
import { pageText, type PdfiumDocument } from '@pdfbastion/core/internal/pdfium';

import type { PageText } from './page-reader.ts';
import { readPages } from './read-pages.ts';

/** What the first phase found, for the second one: both get the same arguments object. */
const found = new WeakMap<object, readonly PageText[]>();

/** The pages read for a step, once. @internal */
export function takePages(args: object): readonly PageText[] {
  const pages = found.get(args) ?? [];
  found.delete(args);
  return pages;
}

function checkLanguage(bytes: Uint8Array): void {
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
    throw new PdfBastionError(
      'INVALID_ARGUMENT',
      'ocr: "language" is compressed (gzip): decompress the file first.',
      { details: { path: 'language' } },
    );
  }
}

/** @internal */
export const ocr: OperationImplementation = {
  run: async (ctx, raw) => {
    const context = ctx as OperationContext<PdfiumDocument>;
    const { engine, doc, signal, warn } = context;
    const args = raw as OcrArgs;
    const force = args.force ?? false;
    const language = await context.readInput(args.language);
    checkLanguage(language);

    const indexes = resolvePages(args.pages ?? 'all', engine.pageCount(doc)).filter((index) => {
      if (force || pageText(doc, index).trim() === '') return true;
      warn(
        'OCR_PAGE_SKIPPED',
        `Page ${index + 1} already has text and was not read: use "force" to read it too.`,
        index + 1,
      );
      return false;
    });
    if (indexes.length === 0) return;

    let done = 0;
    const pages = await readPages({
      pdf: await engine.save(doc, {
        deterministic: true,
        keepJavaScript: true,
        incremental: false,
      }),
      language,
      options: { dpi: args.dpi, force },
      indexes,
      signal,
      onPage: () => {
        done += 1;
        context.progress(done / indexes.length);
      },
      warn,
    });
    for (const page of pages) {
      if (page.lines.length > 0) continue;
      warn(
        'OCR_NO_TEXT',
        `No ${force ? 'new ' : ''}text was found on page ${page.index + 1}.`,
        page.index + 1,
      );
    }
    found.set(args, pages);
  },
};
