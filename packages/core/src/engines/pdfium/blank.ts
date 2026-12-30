/**
 * Which pages are blank, for `removeBlankPages()` and `blankPages()`. A page is drawn, and what
 * differs from its paper is looked at. When in doubt a page is not blank: a page too many can be
 * removed later, a lost one cannot come back. Loaded on first use.
 */
import type { OperationContext, OperationImplementation } from '../../api/plugin.ts';
import { PdfBastionError } from '../../errors.ts';
import type { CoreArgs } from '../../operations/core-schemas.ts';
import { keepBlankPages } from '../../runtime/blank-pages.ts';
import { resolvePages } from '../../runtime/pages.ts';
import { composite } from '../../runtime/render.ts';
import {
  annotationCount,
  type PdfiumDocument,
  renderPage,
  type RenderedBitmap,
} from './adapter.ts';
import { pageText } from './text.ts';

/** Enough to see a full stop, or a line drawn with a pencil. */
const DPI = 100;
/** Pixels drawn at most: a poster is looked at from further away. */
const MOST_PIXELS = 4_000_000;
/** How much darker (or lighter) than the paper ink is, of 255. The back of a sheet shows less. */
const CONTRAST = 36;
/** A white sheet, even old or badly lit, is lighter than this… */
const PAPER_LIGHT = 150;
/** …and its red, green and blue are this close: a colored page says something. */
const PAPER_TINT = 70;
/** Dust is no larger than this, in millimeters, once blurred by the drawing. */
const SPECK = 1.3;
/** This many specks are not dust: a dotted line, a very small text. */
const MANY_SPECKS = 60;
/** The shadow of the edges of a sheet stays this close to them, in millimeters. */
const EDGE = 6;

/** @internal */
export interface Bitmap {
  readonly data: Uint8ClampedArray;
  readonly width: number;
  readonly height: number;
}

/** The most common value of each channel: the paper. */
function paperOf({ data }: Bitmap): [number, number, number] {
  const counts = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)] as const;
  for (let i = 0; i < data.length; i += 4) {
    counts.forEach((count, c) => {
      const value = data[i + c] ?? 0;
      count[value] = (count[value] ?? 0) + 1;
    });
  }
  const half = data.length / 8;
  const median = (count: Uint32Array): number => {
    let sum = 0;
    return count.findIndex((n) => (sum += n) >= half);
  };
  return [median(counts[0]), median(counts[1]), median(counts[2])];
}

/**
 * Whether a page, drawn over white, shows nothing but paper.
 *
 * @internal
 */
export function isBlankBitmap(bitmap: Bitmap, dpi: number): boolean {
  const { data, width, height } = bitmap;
  const [red, green, blue] = paperOf(bitmap);
  const lightest = Math.max(red, green, blue);
  if (lightest < PAPER_LIGHT || lightest - Math.min(red, green, blue) > PAPER_TINT) return false;

  const ink = new Uint8Array(width * height);
  for (let i = 0; i < ink.length; i += 1) {
    const at = i * 4;
    const far = Math.max(
      Math.abs((data[at] ?? 0) - red),
      Math.abs((data[at + 1] ?? 0) - green),
      Math.abs((data[at + 2] ?? 0) - blue),
    );
    if (far > CONTRAST) ink[i] = 1;
  }

  const perMm = dpi / 25.4;
  const speck = Math.max(2, SPECK * perMm);
  const edge = Math.round(EDGE * perMm);
  let specks = 0;
  const stack: number[] = [];
  for (let start = 0; start < ink.length; start += 1) {
    if (ink[start] !== 1) continue;
    // One mark: the pixels of ink that touch each other.
    let [left, right, top, bottom, deepest] = [width, 0, height, 0, 0];
    let onEdge = false;
    ink[start] = 0;
    stack.push(start);
    for (let at = stack.pop(); at !== undefined; at = stack.pop()) {
      const x = at % width;
      const y = (at - x) / width;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
      const toEdge = Math.min(x, y, width - 1 - x, height - 1 - y);
      deepest = Math.max(deepest, toEdge);
      onEdge ||= toEdge === 0;
      for (let ny = Math.max(0, y - 1); ny <= Math.min(height - 1, y + 1); ny += 1) {
        for (let nx = Math.max(0, x - 1); nx <= Math.min(width - 1, x + 1); nx += 1) {
          const next = ny * width + nx;
          if (ink[next] !== 1) continue;
          ink[next] = 0;
          stack.push(next);
        }
      }
    }
    // A shadow touches an edge and stays along it.
    if (onEdge && deepest < edge) continue;
    if (right - left + 1 > speck || bottom - top + 1 > speck) return false;
    specks += 1;
    if (specks >= MANY_SPECKS) return false;
  }
  return true;
}

/** Whether a page (0-based) is blank. @internal */
export function isBlankPage(doc: PdfiumDocument, index: number): boolean {
  // Text that cannot be seen (white, or behind a scan) still counts: it can be searched.
  if (annotationCount(doc, index) > 0 || pageText(doc, index).trim() !== '') return false;
  let dpi = DPI;
  let bitmap: RenderedBitmap | undefined;
  while (!bitmap) {
    try {
      bitmap = renderPage(doc, index, dpi / 72, MOST_PIXELS);
    } catch (error) {
      if (!(error instanceof PdfBastionError) || error.code !== 'LIMIT_EXCEEDED' || dpi < 5) {
        throw error;
      }
      dpi /= 2;
    }
  }
  composite(bitmap, '#ffffff');
  return isBlankBitmap(bitmap, dpi);
}

/** `removeBlankPages`, first phase: find them. pdf-lib then removes them, with what leads there. */
export const findBlank: OperationImplementation = {
  run: async (ctx, raw) => {
    const { engine, doc, signal, progress } = ctx as OperationContext<PdfiumDocument>;
    const args = raw as CoreArgs<'removeBlankPages'>;
    const count = engine.pageCount(doc);
    const indexes = [...new Set(resolvePages(args.pages ?? 'all', count))];
    const blank: number[] = [];
    for (const [i, index] of indexes.entries()) {
      // Let an abort through between two pages.
      if (i % 8 === 0) await new Promise((resolve) => setTimeout(resolve, 0));
      if (signal.aborted) return;
      if (isBlankPage(doc, index)) blank.push(index);
      progress((i + 1) / indexes.length);
    }
    if (blank.length === count) {
      throw new PdfBastionError(
        'INVALID_INPUT',
        'Every page of the document is blank: nothing would be left.',
        { details: { pageCount: count } },
      );
    }
    keepBlankPages(args, blank);
  },
};
