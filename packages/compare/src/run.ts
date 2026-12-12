/**
 * `compare()`: opens both documents, pairs their pages, and compares each pair. One pair of pages
 * is in memory at a time.
 */
import {
  isPdfBastionError,
  type PageSelection,
  PdfBastionError,
  type PdfSource,
} from '@pdfbastion/core';
import { openInput, type OpenedInput, resolvePages } from '@pdfbastion/core/internal';

import { changedRegions, diffPixels, highlight } from './pixels.ts';
import { type PagePair, pairInOrder, pairPages, textChanges } from './text.ts';
import type { CompareOptions, CompareResult, PageComparison } from './types.ts';

/** Changes closer than this, in points, are one region. */
const REACH = 8;
/** Largest difference image, as for rendered pages. */
const MAX_PIXELS = 50_000_000;

interface Settings {
  readonly pages: PageSelection;
  readonly dpi: number;
  readonly threshold: number;
  readonly visual: boolean;
  readonly text: boolean;
  readonly images: boolean;
}

function invalid(message: string): PdfBastionError {
  return new PdfBastionError('INVALID_ARGUMENT', message);
}

function settings(options: CompareOptions): Settings {
  const { pages = 'all', dpi = 96, threshold = 0.1, modes = ['visual', 'text'] } = options;
  if (typeof dpi !== 'number' || !(dpi >= 1 && dpi <= 2400)) {
    throw invalid('compare: dpi must be between 1 and 2400.');
  }
  if (typeof threshold !== 'number' || !(threshold >= 0 && threshold <= 1)) {
    throw invalid('compare: threshold must be between 0 and 1.');
  }
  const known: readonly unknown[] = ['visual', 'text'];
  if (!Array.isArray(modes) || modes.length === 0 || !modes.every((mode) => known.includes(mode))) {
    throw invalid("compare: modes must list 'visual', 'text' or both.");
  }
  return {
    pages,
    dpi,
    threshold,
    visual: modes.includes('visual'),
    text: modes.includes('text'),
    images: options.images ?? true,
  };
}

/** Open one of the two documents; errors say which. */
async function open(
  source: PdfSource,
  which: 'first' | 'second',
  signal: AbortSignal | undefined,
): Promise<OpenedInput> {
  try {
    return await openInput(source, signal);
  } catch (cause) {
    if (!isPdfBastionError(cause)) throw cause;
    const details = { ...cause.details, document: which };
    throw new PdfBastionError(cause.code, `The ${which} document: ${cause.message}`, {
      details,
      cause,
    });
  }
}

const round = (value: number): number => Math.round(value * 100) / 100;

export async function run(
  a: PdfSource,
  b: PdfSource,
  options: CompareOptions,
): Promise<CompareResult> {
  const { signal, onProgress } = options;
  const { pages: selection, dpi, threshold, visual, text, images } = settings(options);
  const check = (): void => {
    if (signal?.aborted) throw new PdfBastionError('ABORTED', 'The operation was aborted.');
  };
  const progress = (percent: number, stage: 'load' | 'run'): void => {
    onProgress?.({ percent, step: stage === 'load' ? -1 : 0, stepCount: 1, stage });
  };

  check();
  progress(0, 'load');
  const opened = await Promise.allSettled([open(a, 'first', signal), open(b, 'second', signal)]);
  const [first, second] = opened;
  try {
    if (first.status === 'rejected') throw first.reason;
    if (second.status === 'rejected') throw second.reason;
    const [docA, docB] = [first.value, second.value];
    check();

    const indexesA = resolvePages(selection, docA.pageCount);
    const indexesB = resolvePages(selection, docB.pageCount);
    const readText = async (doc: OpenedInput, indexes: readonly number[]): Promise<string[]> => {
      const out: string[] = [];
      for (const index of indexes) {
        check();
        out.push(await doc.text(index + 1));
      }
      return out;
    };
    let texts: { readonly a: readonly string[]; readonly b: readonly string[] } | undefined;
    let pairs: PagePair[];
    if (indexesA.length === indexesB.length) {
      pairs = pairInOrder(indexesA.length, indexesB.length);
    } else {
      const [textsA, textsB] = await Promise.all([
        readText(docA, indexesA),
        readText(docB, indexesB),
      ]);
      texts = { a: textsA, b: textsB };
      pairs = pairPages(textsA, textsB);
    }

    const pages: PageComparison[] = [];
    for (const pair of pairs) {
      check();
      progress(Math.round(20 + (pages.length / pairs.length) * 80), 'run');
      const pageA = pair.a === undefined ? undefined : (indexesA[pair.a] ?? 0) + 1;
      const pageB = pair.b === undefined ? undefined : (indexesB[pair.b] ?? 0) + 1;
      if (pageA === undefined || pageB === undefined) {
        if (pageA !== undefined) pages.push({ a: pageA, status: 'removed' });
        if (pageB !== undefined) pages.push({ b: pageB, status: 'added' });
        continue;
      }

      let looks: Pick<PageComparison, 'visualDiff' | 'regions' | 'image'> = {};
      if (visual) {
        const [bitmapA, bitmapB] = await Promise.all([
          docA.bitmap(pageA, dpi),
          docB.bitmap(pageB, dpi),
        ]);
        const width = Math.max(bitmapA.width, bitmapB.width);
        const height = Math.max(bitmapA.height, bitmapB.height);
        if (width * height > MAX_PIXELS) {
          throw new PdfBastionError(
            'LIMIT_EXCEEDED',
            `Pages ${pageA} and ${pageB} need ${width}×${height} pixels to compare: lower the dpi.`,
            { details: { limit: 'pixels', width, height, max: MAX_PIXELS } },
          );
        }
        const pixels = diffPixels(bitmapA, bitmapB, threshold);
        const scale = dpi / 72;
        const regions = changedRegions(pixels, REACH * scale);
        looks = {
          visualDiff: pixels.changed / (width * height),
          regions: regions.map((box) => ({
            x: round(box.x / scale),
            y: round(box.y / scale),
            width: round(box.width / scale),
            height: round(box.height / scale),
          })),
        };
        if (images && pixels.changed > 0) {
          const picture = highlight(bitmapA, bitmapB, pixels, regions, 2 * scale);
          const bytes = await docB.png(picture);
          looks = { ...looks, image: { name: `page-${pageB}.png`, bytes, mimeType: 'image/png' } };
        }
      }

      let changes: PageComparison['textChanges'];
      if (text) {
        const textA = texts?.a[pair.a ?? 0] ?? (await docA.text(pageA));
        const textB = texts?.b[pair.b ?? 0] ?? (await docB.text(pageB));
        changes = textChanges(textA, textB);
      }
      const changed = (looks.visualDiff ?? 0) > 0 || (changes?.length ?? 0) > 0;
      pages.push({
        a: pageA,
        b: pageB,
        status: changed ? 'changed' : 'same',
        ...looks,
        ...(changes === undefined ? {} : { textChanges: changes }),
      });
    }
    check();
    progress(100, 'run');
    return { identical: pages.every((page) => page.status === 'same'), pages };
  } finally {
    for (const result of opened) if (result.status === 'fulfilled') result.value.close();
  }
}
