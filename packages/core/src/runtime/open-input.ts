/**
 * An open document for functions that read one without being methods of `PdfDocument`, such as
 * `compare()`: its pages as raw pixels and text. It lives in its own worker until `close()`.
 */
import type { PageNumber, PageSelection } from '../api/pages.ts';
import type { NamedPdfInput, PdfSource } from '../api/inputs.ts';
import { getConfig } from '../config.ts';
import type { AnnotationData } from '../engines/pdf-lib/annotation-data.ts';
import { checkOptions } from '../recipe/explain.ts';
import type { DocumentAnswers, DocumentRequest } from './document-session.ts';
import { isBinaryInput, readInput } from './read-input.ts';

/** A page drawn over white: RGBA, 4 bytes per pixel, rows top to bottom. @internal */
export interface PageBitmap {
  readonly bytes: Uint8Array<ArrayBuffer>;
  readonly width: number;
  readonly height: number;
}

/** @internal */
export interface OpenedInput {
  readonly pageCount: number;
  text(page: PageNumber): Promise<string>;
  bitmap(page: PageNumber, dpi: number): Promise<PageBitmap>;
  /** Encode pixels as PNG, off the calling thread when there are workers. */
  png(image: PageBitmap): Promise<Uint8Array<ArrayBuffer>>;
  close(): void;
}

/** A source as `{ input, password }`. `readInput` refuses what is not a file. @internal */
export function named(source: PdfSource): NamedPdfInput {
  if (isBinaryInput(source) || typeof source !== 'object' || source === null) {
    return { input: source };
  }
  checkOptions('the document', source, ['input', 'id', 'password']);
  return source;
}

/** The annotations of a document as plain data, read in its own worker. @internal */
export async function openAnnotationData(
  source: PdfSource,
  pages: PageSelection | undefined,
  signal: AbortSignal | undefined,
): Promise<AnnotationData[]> {
  const { input, password } = named(source);
  const { bytes } = await readInput(input, getConfig().limits.maxInputBytes);
  const { openBackend } = await import('./open-document.ts');
  const backend = await openBackend(bytes, password);
  try {
    return (await backend.call({ method: 'annotationData', pages }, signal)) as AnnotationData[];
  } finally {
    backend.close();
  }
}

/** @internal */
export async function openInput(
  source: PdfSource,
  signal: AbortSignal | undefined,
): Promise<OpenedInput> {
  const { input, password } = named(source);
  const { bytes } = await readInput(input, getConfig().limits.maxInputBytes);
  const { openBackend } = await import('./open-document.ts');
  const backend = await openBackend(bytes, password);
  const ask = <M extends 'text' | 'bitmap' | 'png'>(
    request: Extract<DocumentRequest, { method: M }>,
  ): Promise<DocumentAnswers[M]> => backend.call(request, signal) as Promise<DocumentAnswers[M]>;
  return {
    pageCount: backend.pageCount,
    text: async (page) =>
      (await ask<'text'>({ method: 'text', page, withPositions: false })) as string,
    bitmap: (page, dpi) => ask<'bitmap'>({ method: 'bitmap', page, dpi }),
    png: async (image) => (await ask<'png'>({ method: 'png', image })).bytes,
    close: () => {
      backend.close();
    },
  };
}
