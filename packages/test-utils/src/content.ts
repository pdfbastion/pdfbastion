/**
 * Read back what was drawn on a page: its content streams, decoded, and the text shown with
 * standard (WinAnsi) fonts.
 */
import { decodePDFRawStream, PDFArray, PDFRawStream } from '@cantoo/pdf-lib';

import { loadPdf } from './pdfs.ts';

function streamText(value: unknown): string {
  const stream = value instanceof PDFRawStream ? value : undefined;
  if (!stream) return '';
  return String.fromCharCode(...decodePDFRawStream(stream).decode());
}

/** The page's content streams, decoded and joined, in drawing order. 1-based page. */
export async function pageContent(bytes: Uint8Array, page: number): Promise<string> {
  const doc = await loadPdf(bytes);
  const target = doc.getPage(page - 1);
  const contents = target.node.Contents();
  const parts =
    contents instanceof PDFArray
      ? contents.asArray().map((ref) => doc.context.lookup(ref))
      : [contents];
  return parts.map((part) => streamText(part)).join('\n');
}

/** Strings shown with `Tj` (hex strings, as pdf-lib writes them), in drawing order. */
export function shownText(content: string): string[] {
  return [...content.matchAll(/<([0-9A-Fa-f]*)> Tj/g)].map(([, hex = '']) =>
    String.fromCharCode(...(hex.match(/../g) ?? []).map((pair) => Number.parseInt(pair, 16))),
  );
}
