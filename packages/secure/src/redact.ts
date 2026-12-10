/**
 * `redact`, first phase, on PDFium: page content (text, images, paths) under the areas and the
 * matched text is removed and covered. The second phase (`redact-finish.ts`, on pdf-lib) handles
 * what lies outside the page content.
 */
import {
  PdfBastionError,
  type OperationContext,
  type OperationImplementation,
} from '@pdfbastion/core';
import { queryPattern, type SecureArgs } from '@pdfbastion/core/internal';
import { type PdfiumDocument, redactPages } from '@pdfbastion/core/internal/pdfium';

/** The patterns a redaction looks for: exact texts, then regular expressions. @internal */
export function redactPatterns(args: SecureArgs<'redact'>): RegExp[] {
  return [
    ...(args.text ?? []).map((t) => queryPattern(t)),
    ...(args.patterns ?? []).map((p) => queryPattern(p)),
  ];
}

/** A redaction color: opaque, whatever the alpha given. */
function rgb(color: `#${string}` | undefined): [number, number, number] {
  if (color === undefined) return [0, 0, 0];
  const hex = color.slice(1);
  const full = hex.length === 3 ? [...hex].map((c) => c + c).join('') : hex.slice(0, 6);
  return [0, 2, 4].map((i) => Number.parseInt(full.slice(i, i + 2), 16)) as [
    number,
    number,
    number,
  ];
}

/** 0-based index of a page number (negative from the end). */
function pageIndex(page: number, count: number): number {
  const index = page > 0 ? page - 1 : count + page;
  if (index < 0 || index >= count) {
    throw new PdfBastionError(
      'INVALID_ARGUMENT',
      `Redaction area on page ${page}, but the document has ${count} pages.`,
      { details: { page, pageCount: count } },
    );
  }
  return index;
}

/** @internal */
export const redact: OperationImplementation = {
  run: (ctx, raw) => {
    const context = ctx as OperationContext<PdfiumDocument>;
    const args = raw as SecureArgs<'redact'>;
    if ((args.detect?.length ?? 0) > 0) {
      return Promise.reject(
        new PdfBastionError(
          'UNSUPPORTED_FEATURE',
          'Personal-data detection (redact({ detect })) is not available in this version yet.',
        ),
      );
    }
    const count = context.engine.pageCount(context.doc);
    const report = redactPages(
      context.doc,
      {
        pages: (args.areas ?? []).map((area) => ({
          index: pageIndex(area.page, count),
          areas: [area.rect],
        })),
        patterns: redactPatterns(args),
        fill: rgb(args.fill),
        overlayText: args.overlayText,
      },
      () => {
        if (context.signal.aborted) throw new PdfBastionError('ABORTED', 'The run was aborted.');
      },
    );
    if (report.pagesWithImages.length > 0) {
      context.warn(
        'TEXT_IN_IMAGES',
        `Text drawn inside images cannot be found without OCR: check page${report.pagesWithImages.length === 1 ? '' : 's'} ${report.pagesWithImages.join(', ')}.`,
      );
    }
    if (report.imagesRemoved > 0) {
      context.warn(
        'IMAGES_REMOVED',
        `${report.imagesRemoved} image${report.imagesRemoved === 1 ? ' was' : 's were'} too large to redact pixel by pixel and ${report.imagesRemoved === 1 ? 'was' : 'were'} removed.`,
      );
    }
    return Promise.resolve();
  },
};
