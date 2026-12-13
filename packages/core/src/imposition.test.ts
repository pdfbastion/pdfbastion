/**
 * `nUp` and `booklet`: which page lands where (text positions), how it is drawn (rendered
 * pixels), and what happens to what belonged to the source pages.
 */
import { CORPUS, corpusUrl, loadPdf, samplePdf } from '@pdfbastion/test-utils';
import { afterAll, describe, expect, it } from 'vitest';

import type { PdfBastionWarning } from './api/results.ts';
import { resetConfig } from './config.ts';
import { bookletOrder } from './engines/pdf-lib/imposition.ts';
import { readOutline } from './engines/pdf-lib/outline.ts';
import { isPdfBastionError } from './errors.ts';
import { decodePng, type Pixels } from './golden/golden.ts';
import { pdf, runRecipe } from './pipeline.ts';
import { shutdownWorkerPool } from './runtime/run.ts';

// This package has no Node typings: the Node API used here is typed by hand.
const fsModule = 'node:fs/promises';
const fs = (await import(fsModule)) as { readFile: (url: URL) => Promise<Uint8Array> };

afterAll(async () => {
  resetConfig();
  await shutdownWorkerPool();
});

/** Size of each page, rounded to the point. */
async function sizes(bytes: Uint8Array): Promise<[number, number][]> {
  const doc = await loadPdf(bytes);
  return doc.getPages().map((page) => [Math.round(page.getWidth()), Math.round(page.getHeight())]);
}

/** For each sheet, the text of each source page and where its cell is: `[label, column, row]`. */
async function grid(
  bytes: Uint8Array,
  columns: number,
  rows: number,
): Promise<[string, number, number][][]> {
  const sheets = await sizes(bytes);
  const runs = await pdf(bytes).toText({ withPositions: true });
  return sheets.map(([width, height], i) =>
    runs
      .filter((run) => run.page === i + 1)
      .map((run): [string, number, number] => [
        run.text.trim().replace('Page ', ''),
        Math.floor((run.area.x / width) * columns),
        Math.floor((run.area.y / height) * rows),
      ])
      .sort((a, b) => a[2] - b[2] || a[1] - b[1]),
  );
}

async function errorCode(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
    return 'resolved';
  } catch (error) {
    return isPdfBastionError(error) ? error.code : 'other';
  }
}

async function render(bytes: Uint8Array): Promise<Pixels[]> {
  const images = await pdf(bytes).toImages({ dpi: 72 });
  return Promise.all(images.map((image) => decodePng(image.bytes)));
}

function rgbAt(pixels: Pixels, x: number, y: number): number[] {
  const i = (Math.round(y) * pixels.width + Math.round(x)) * 4;
  return [...pixels.data.slice(i, i + 3)];
}
const isRed = ([r = 0, g = 255, b = 255]: number[]): boolean => r > 200 && g < 60 && b < 60;
const isWhite = (rgb: number[]): boolean => rgb.every((channel) => channel > 240);

describe('nUp', () => {
  it('puts 2 portrait pages side by side on a landscape sheet', async () => {
    const out = await pdf(await samplePdf({ pages: 3 }))
      .nUp({ perSheet: 2 })
      .save();
    expect(await sizes(out)).toEqual([
      [842, 595],
      [842, 595],
    ]);
    expect(await grid(out, 2, 1)).toEqual([
      [
        ['p1', 0, 0],
        ['p2', 1, 0],
      ],
      [['p3', 0, 0]],
    ]);
  });

  it('stacks 2 landscape pages on a portrait sheet', async () => {
    const slides = await samplePdf({ pages: 2, size: [842, 595] });
    const out = await pdf(slides).nUp({ perSheet: 2, sheetSize: 'A4' }).save();
    expect(await sizes(out)).toEqual([[595, 842]]);
    expect(await grid(out, 1, 2)).toEqual([
      [
        ['p1', 0, 0],
        ['p2', 0, 1],
      ],
    ]);
  });

  it('fills rows from the left, or from the right', async () => {
    const main = await samplePdf({ pages: 4 });
    expect(await grid(await pdf(main).nUp({ perSheet: 4 }).save(), 2, 2)).toEqual([
      [
        ['p1', 0, 0],
        ['p2', 1, 0],
        ['p3', 0, 1],
        ['p4', 1, 1],
      ],
    ]);
    expect(await grid(await pdf(main).nUp({ perSheet: 4, direction: 'rtl' }).save(), 2, 2)).toEqual(
      [
        [
          ['p2', 0, 0],
          ['p1', 1, 0],
          ['p4', 0, 1],
          ['p3', 1, 1],
        ],
      ],
    );
  });

  it.each([
    [6, 3, 2],
    [9, 3, 3],
    [16, 4, 4],
  ] as const)('lays out %i pages in %i × %i', async (perSheet, columns, rows) => {
    const main = await samplePdf({ pages: perSheet + 1 });
    const [first, second] = await grid(await pdf(main).nUp({ perSheet }).save(), columns, rows);
    expect(first).toEqual(
      Array.from({ length: perSheet }, (_, i) => [
        `p${i + 1}`,
        i % columns,
        Math.floor(i / columns),
      ]),
    );
    expect(second).toEqual([[`p${perSheet + 1}`, 0, 0]]);
  });

  it('draws rotated pages upright, with margin, gap and border', async () => {
    const rotated = await fs.readFile(corpusUrl('rotated.pdf'));
    const marked = await pdf(rotated)
      .addShape({
        shape: { type: 'rectangle', x: 0, y: 0, width: 200, height: 150 },
        fill: '#ff0000',
      })
      .save();
    const sheetSize = { width: 420, height: 420 };
    const [sheet] = await render(
      await pdf(marked)
        .nUp({ perSheet: 4, sheetSize, margin: 10, gap: 20, border: '#0000ff' })
        .save(),
    );
    if (!sheet) throw new Error('No sheet');
    const frames = (await pdf(marked).info()).pages;
    frames.forEach((page, i) => {
      // Cells are 190 × 190; each page is centered in its cell.
      const scale = Math.min(190 / page.width, 190 / page.height);
      const left = 10 + (i % 2) * 210 + (190 - page.width * scale) / 2;
      const top = 10 + Math.floor(i / 2) * 210 + (190 - page.height * scale) / 2;
      const right = left + page.width * scale;
      const bottom = top + page.height * scale;
      expect(isRed(rgbAt(sheet, left + 4, top + 4))).toBe(true);
      expect(isWhite(rgbAt(sheet, right - 4, bottom - 4))).toBe(true);
      expect(isWhite(rgbAt(sheet, left + 4, bottom - 4))).toBe(true);
    });
    expect(isWhite(rgbAt(sheet, 210, 210))).toBe(true);
  });

  it('does not show what the crop box hides', async () => {
    const doc = await loadPdf(await samplePdf({ pages: 1, size: [200, 200] }));
    const page = doc.getPage(0);
    page.drawRectangle({ x: 0, y: 0, width: 200, height: 200 });
    page.setCropBox(50, 50, 100, 100);
    const [sheet] = await render(
      await pdf(new Uint8Array(await doc.save()))
        .nUp({ perSheet: 2, sheetSize: { width: 300, height: 200 } })
        .save(),
    );
    if (!sheet) throw new Error('No sheet');
    // Cell 150 × 200: the 100 × 100 page is drawn 150 × 150, centered.
    expect(isWhite(rgbAt(sheet, 75, 100))).toBe(false);
    expect(isWhite(rgbAt(sheet, 75, 10))).toBe(true);
    expect(isWhite(rgbAt(sheet, 160, 100))).toBe(true);
  });

  it('points the bookmarks at the sheets', async () => {
    const main = await samplePdf({
      pages: 4,
      bookmarks: [
        { title: 'One', page: 1 },
        { title: 'Four', page: 4 },
      ],
    });
    const out = await loadPdf(await pdf(main).nUp({ perSheet: 2 }).save());
    expect(readOutline(out, 1).map((entry) => [entry.title, entry.pageIndex])).toEqual([
      ['One', 0],
      ['Four', 1],
    ]);
  });

  it('warns that form fields are gone', async () => {
    const main = await samplePdf({ pages: 2, fields: [{ name: 'city', page: 2 }] });
    const warnings: PdfBastionWarning[] = [];
    const out = await pdf(main)
      .nUp({ perSheet: 2 })
      .save({ onWarning: (warning) => warnings.push(warning) });
    expect(warnings.map((warning) => [warning.code, warning.page])).toEqual([
      ['ANNOTATIONS_NOT_KEPT', 2],
    ]);
    expect((await loadPdf(out)).getForm().getFields()).toEqual([]);
  });

  it('refuses margins that leave no room, and other page counts', async () => {
    const main = await samplePdf({ pages: 2 });
    expect(await errorCode(pdf(main).nUp({ perSheet: 2, margin: 400 }).save())).toBe(
      'INVALID_ARGUMENT',
    );
    expect(
      await errorCode(
        pdf(main)
          .nUp({ perSheet: 3 as 2 })
          .save(),
      ),
    ).not.toBe('resolved');
  });
});

describe('booklet', () => {
  it('orders the pages for folding', () => {
    expect(bookletOrder(8, 'left')).toEqual([
      [7, 0],
      [1, 6],
      [5, 2],
      [3, 4],
    ]);
    expect(bookletOrder(8, 'right')).toEqual([
      [0, 7],
      [6, 1],
      [2, 5],
      [4, 3],
    ]);
    expect(bookletOrder(5, 'left')).toEqual([
      [undefined, 0],
      [1, undefined],
      [undefined, 2],
      [3, 4],
    ]);
  });

  it('puts two pages on each side, with blanks up to a multiple of 4', async () => {
    const out = await pdf(await samplePdf({ pages: 3 }))
      .booklet()
      .save();
    expect(await sizes(out)).toEqual([
      [1191, 842],
      [1191, 842],
    ]);
    expect(await grid(out, 2, 1)).toEqual([
      [['p1', 1, 0]],
      [
        ['p2', 0, 0],
        ['p3', 1, 0],
      ],
    ]);
  });

  it('turns a named sheet to landscape and keeps the gutter free', async () => {
    const main = await samplePdf({ pages: 4, size: [300, 400] });
    const out = await pdf(main)
      .addShape({
        shape: { type: 'rectangle', x: 0, y: 0, width: 300, height: 400 },
        fill: '#ff0000',
      })
      .booklet({ sheetSize: 'A4', gutter: 20 })
      .save();
    expect(await sizes(out)).toEqual([
      [842, 595],
      [842, 595],
    ]);
    const [front] = await render(out);
    if (!front) throw new Error('No sheet');
    expect(isWhite(rgbAt(front, 421 - 15, 297))).toBe(true);
    expect(isWhite(rgbAt(front, 421 + 15, 297))).toBe(true);
    expect(isRed(rgbAt(front, 200, 297))).toBe(true);
    expect(isRed(rgbAt(front, 640, 297))).toBe(true);
  });
});

describe('imposition', () => {
  it('gives the same file from a recipe, every time', async () => {
    const main = await samplePdf({ pages: 5 });
    const pipeline = pdf(main, { id: 'main' }).nUp({ perSheet: 4, border: '#999999' }).booklet();
    const result = await runRecipe(
      { ...pipeline.toRecipe(), output: { kind: 'pdf', options: { deterministic: true } } },
      { inputs: { main } },
    );
    expect(result.kind).toBe('pdf');
    if (result.kind === 'pdf') {
      expect(result.bytes).toEqual(await pipeline.save({ deterministic: true }));
    }
  });

  it.each(Object.keys(CORPUS).filter((file) => !/^(encrypted|owner)/.test(file)))(
    'keeps the text of %s',
    async (file) => {
      const input = await fs.readFile(corpusUrl(file));
      const words = (text: string): string[] => text.split(/\s+/).filter(Boolean).sort();
      const source = await pdf(input).toText();
      const flat = pdf(input);
      expect(words(await pdf(await flat.nUp({ perSheet: 4 }).save()).toText())).toEqual(
        words(source),
      );
      expect(words(await pdf(await flat.booklet().save()).toText())).toEqual(words(source));
    },
  );
});
