/**
 * Content operations (addText, addImage, addShape, watermark, pageNumbers, headerFooter): what
 * they draw (read back from the content streams), where (rendered pixels), and their errors.
 */
import {
  corpusUrl,
  loadPdf,
  pageContent,
  samplePdf,
  shownText,
  testFont,
} from '@pdfbastion/test-utils';
import { afterAll, describe, expect, it, vi } from 'vitest';

import { configure, resetConfig } from './config.ts';
import { decodePng, type Pixels } from './golden/golden.ts';
import { isPdfBastionError, type PdfBastionError } from './errors.ts';
import { pdf } from './pipeline.ts';
import { shutdownWorkerPool } from './runtime/run.ts';

// This package has no Node typings: the Node API used here is typed by hand.
const fsModule = 'node:fs/promises';
const fs = (await import(fsModule)) as { readFile: (url: URL) => Promise<Uint8Array> };

afterAll(async () => {
  resetConfig();
  await shutdownWorkerPool();
});

async function rejection(promise: Promise<unknown>): Promise<PdfBastionError> {
  try {
    await promise;
  } catch (error) {
    if (isPdfBastionError(error)) return error;
    throw error;
  }
  throw new Error('Expected a rejection');
}

async function render(bytes: Uint8Array, dpi = 72): Promise<Pixels[]> {
  const images = await pdf(bytes).toImages({ dpi });
  return Promise.all(images.map((image) => decodePng(image.bytes)));
}

/** RGB of a pixel. */
function rgbAt(pixels: Pixels, x: number, y: number): [number, number, number] {
  const i = (Math.round(y) * pixels.width + Math.round(x)) * 4;
  return [pixels.data[i] ?? -1, pixels.data[i + 1] ?? -1, pixels.data[i + 2] ?? -1];
}

const isRed = ([r, g, b]: number[]): boolean =>
  (r ?? 0) > 200 && (g ?? 255) < 60 && (b ?? 255) < 60;
const isBlue = ([r, g, b]: number[]): boolean =>
  (r ?? 255) < 60 && (g ?? 255) < 60 && (b ?? 0) > 200;
const isWhite = (rgb: number[]): boolean => rgb.every((channel) => channel > 240);
const isDark = (rgb: number[]): boolean => rgb.every((channel) => channel < 100);

/** Whether a pixel of the box [x0, x1] × [y0, y1] is inked (thin strokes are antialiased gray). */
function anyInk(pixels: Pixels, x0: number, y0: number, x1: number, y1: number): boolean {
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++)
      if (rgbAt(pixels, x, y).every((channel) => channel < 200)) return true;
  }
  return false;
}

/** A 100 × 100 page, rendered at 72 dpi: 1 pixel per point. */
const square = (): Promise<Uint8Array<ArrayBuffer>> => samplePdf({ pages: 1, size: [100, 100] });

describe('coordinates', () => {
  it('start at the top-left of the displayed page, whatever its /Rotate', async () => {
    const rotated = await fs.readFile(corpusUrl('rotated.pdf'));
    const out = await pdf(rotated)
      .addShape({
        shape: { type: 'rectangle', x: 0, y: 0, width: 60, height: 40 },
        fill: '#ff0000',
      })
      .save();
    const pages = await render(out, 36);
    expect(pages).toHaveLength(4);
    for (const page of pages) {
      // 60 × 40 points = 30 × 20 pixels at 36 dpi, in the displayed top-left corner.
      expect(isRed(rgbAt(page, 2, 2))).toBe(true);
      expect(isRed(rgbAt(page, 27, 17))).toBe(true);
      expect(isWhite(rgbAt(page, 33, 2))).toBe(true);
      expect(isWhite(rgbAt(page, 2, 23))).toBe(true);
      expect(isWhite(rgbAt(page, page.width - 3, page.height - 3))).toBe(true);
    }
  });
});

describe('addShape', () => {
  it('fills, strokes, and draws lines', async () => {
    const out = await pdf(await square())
      .addShape({
        shape: { type: 'ellipse', x: 10, y: 10, width: 40, height: 40 },
        fill: '#0000ff',
      })
      .addShape({
        shape: { type: 'line', from: { x: 0, y: 80 }, to: { x: 100, y: 80 } },
        strokeWidth: 4,
      })
      .addShape({ shape: { type: 'rectangle', x: 60, y: 10, width: 30, height: 30 } })
      .save();
    const [page] = await render(out);
    if (!page) throw new Error('No page');
    expect(isBlue(rgbAt(page, 30, 30))).toBe(true);
    // Corner of the ellipse's bounding box: outside the ellipse.
    expect(isWhite(rgbAt(page, 12, 12))).toBe(true);
    expect(isDark(rgbAt(page, 50, 80))).toBe(true);
    // A shape with neither fill nor stroke gets a black outline.
    expect(anyInk(page, 58, 25, 62, 25)).toBe(true);
    expect(anyInk(page, 63, 13, 87, 37)).toBe(false);
  });
});

describe('addText', () => {
  it('writes the text, its top-left corner at `at`', async () => {
    const out = await pdf(await square())
      .addText({ text: 'MMMM', at: { x: 10, y: 10 }, size: 20 })
      .save();
    expect(shownText(await pageContent(out, 1))).toContain('MMMM');
    const [page] = await render(out);
    if (!page) throw new Error('No page');
    expect(anyInk(page, 10, 12, 30, 28)).toBe(true);
    // Nothing above the box nor left of it.
    expect(anyInk(page, 0, 0, 99, 8)).toBe(false);
    expect(anyInk(page, 0, 0, 8, 99)).toBe(false);
  });

  it('wraps inside maxWidth', async () => {
    const out = await pdf(await square())
      .addText({ text: 'one two three four', at: { x: 0, y: 0 }, maxWidth: 60 })
      .save();
    expect(shownText(await pageContent(out, 1))).toEqual(['Page p1', 'one two', 'three four']);
  });

  it('draws on a blank page, which has no content yet', async () => {
    const out = await pdf(await square())
      .insertBlank({ after: 1 })
      .addText({ text: 'Blank', at: { x: 0, y: 0 }, pages: '2' })
      .save();
    expect(shownText(await pageContent(out, 2))).toEqual(['Blank']);
  });

  it('only draws on the selected pages', async () => {
    const out = await pdf(await samplePdf({ pages: 3 }))
      .addText({ text: 'Hi', at: { x: 0, y: 0 }, pages: 'even' })
      .save();
    expect(shownText(await pageContent(out, 1))).toEqual(['Page p1']);
    expect(shownText(await pageContent(out, 2))).toEqual(['Page p2', 'Hi']);
  });

  it('names a character the standard fonts cannot write', async () => {
    const error = await rejection(
      pdf(await square())
        .addText({ text: 'Ωmega', at: { x: 0, y: 0 } })
        .save(),
    );
    expect(error.code).toBe('INVALID_ARGUMENT');
    expect(error.message).toContain('"Ω" (U+03A9)');
    expect(error.message).toContain('font: { file }');
  });

  it('refuses a font without outlines, such as the NISC18030 of macOS', async () => {
    // Without its measures: the table is there, under a name that nothing reads.
    const file = testFont('ABC');
    const at = Array.from(file, (byte) => String.fromCharCode(byte))
      .join('')
      .indexOf('hhea');
    expect(at).toBeGreaterThan(0);
    file[at] = 'x'.charCodeAt(0);
    const error = await rejection(
      pdf(await samplePdf({ pages: 1 }))
        .addText({ text: 'A', at: { x: 0, y: 0 }, font: { file } })
        .save(),
    );
    expect(error.code).toBe('INVALID_INPUT');
    expect(error.message).toContain('can be embedded');
  });

  it('embeds a font whole when it cannot be reduced, such as the Courier New of macOS', async () => {
    const { default: fontkit } = await import('@cantoo/fontkit');
    const file = testFont(String.fromCharCode(...Array.from({ length: 200 }, (_, i) => 65 + i)));
    const text = { text: 'AB', at: { x: 20, y: 20 }, font: { file } };
    const reduced = await pdf(await samplePdf({ pages: 1 }))
      .addText(text)
      .save();
    // The first call is the check; the next ones embed the font.
    const create = vi.spyOn(fontkit, 'create').mockImplementationOnce(() => {
      throw new Error('Cannot decode glyph 0');
    });
    configure({ workers: { enabled: false } });
    try {
      const whole = await pdf(await samplePdf({ pages: 1 }))
        .addText(text)
        .save();
      expect(create.mock.calls.length).toBeGreaterThan(1);
      expect(whole.length).toBeGreaterThan(reduced.length + 500);
      expect(await pdf(whole).toText()).toContain('AB');
    } finally {
      configure({ workers: { enabled: true } });
      create.mockRestore();
    }
  });

  it('embeds a font file as a subset, with the same bytes on every run', async () => {
    const font = testFont('ABCΩ');
    const run = async (): Promise<Uint8Array> =>
      pdf(await square())
        .addText({ text: 'ABΩ', at: { x: 0, y: 0 }, font: { file: font } })
        .save({ deterministic: true });
    const out = await run();
    const doc = await loadPdf(out);
    const fonts = doc.context
      .enumerateIndirectObjects()
      .map(([, object]) => object.toString())
      .filter((text) => text.includes('/FontFile2'));
    expect(fonts).toHaveLength(1);
    expect(await run()).toEqual(out);
  });

  it('names a character the font file has no glyph for', async () => {
    const error = await rejection(
      pdf(await square())
        .addText({ text: 'ABD', at: { x: 0, y: 0 }, font: { file: testFont('ABC') } })
        .save(),
    );
    expect(error.code).toBe('INVALID_ARGUMENT');
    expect(error.message).toContain('no glyph for "D" (U+0044)');
  });

  it('rejects a file that is not a font', async () => {
    const error = await rejection(
      pdf(await square())
        .addText({ text: 'A', at: { x: 0, y: 0 }, font: { file: new Uint8Array(64) } })
        .save(),
    );
    expect(error.code).toBe('INVALID_INPUT');
  });

  it('records font files as recipe inputs', () => {
    const recipe = pdf(new Uint8Array(8))
      .addText({ text: 'A', at: { x: 0, y: 0 }, font: { file: testFont('A') } })
      .toRecipe();
    expect(recipe.steps.at(-1)).toMatchObject({
      op: 'addText',
      args: { font: { file: { $input: expect.any(String) as string } } },
    });
  });
});

describe('addImage', () => {
  it('draws an image, keeping its ratio when only the width is given', async () => {
    const blue = await pdf(await samplePdf({ pages: 1, size: [40, 20] }))
      .addShape({
        shape: { type: 'rectangle', x: 0, y: 0, width: 40, height: 20 },
        fill: '#0000ff',
      })
      .toImages({ dpi: 72 });
    const out = await pdf(await square())
      .addImage({ image: blue[0]?.bytes ?? new Uint8Array(), at: { x: 10, y: 10, width: 80 } })
      .save();
    const [page] = await render(out);
    if (!page) throw new Error('No page');
    // 80 × 40 at (10, 10).
    expect(isBlue(rgbAt(page, 12, 12))).toBe(true);
    expect(isBlue(rgbAt(page, 88, 48))).toBe(true);
    expect(isWhite(rgbAt(page, 50, 55))).toBe(true);
  });

  it('rejects bytes that are not an image', async () => {
    const error = await rejection(
      pdf(await square())
        .addImage({ image: new Uint8Array(32), at: { x: 0, y: 0 } })
        .save(),
    );
    expect(error.code).toBe('INVALID_INPUT');
  });
});

describe('watermark', () => {
  it('draws over the content, or behind it', async () => {
    const input = await samplePdf({ pages: 1 });
    const front = await pdf(input).watermark({ text: 'DRAFT' }).save();
    const behind = await pdf(input).watermark({ text: 'DRAFT', behind: true }).save();
    expect(shownText(await pageContent(front, 1))).toEqual(['Page p1', 'DRAFT']);
    expect(shownText(await pageContent(behind, 1))).toEqual(['DRAFT', 'Page p1']);
  });

  it('is see-through by default', async () => {
    const out = await pdf(await square())
      .watermark({
        image: (await pdf(await square()).toImages({ dpi: 72 }))[0]?.bytes ?? new Uint8Array(),
      })
      .save();
    const doc = await loadPdf(out);
    const states = doc.context
      .enumerateIndirectObjects()
      .map(([, object]) => object.toString())
      .filter((text) => text.includes('/ExtGState'));
    expect(states.join('\n')).toContain('/ca 0.3');
  });

  it('needs a text or an image', async () => {
    const error = await rejection(
      pdf(await square())
        .watermark({ text: '' })
        .save(),
    );
    expect(error.code).toBe('INVALID_ARGUMENT');
  });
});

describe('rotate', () => {
  it.each([0, 90])('turns text clockwise around `at`, on a page turned by %i', async (turn) => {
    let page = pdf(await samplePdf({ pages: 1, size: [400, 400] }));
    if (turn === 90) page = page.rotate({ degrees: 90 });
    const areaAt = async (rotate: number) => {
      const runs = await page
        .addText({ text: 'Turned', at: { x: 200, y: 200 }, size: 20, rotate })
        .toText({ withPositions: true });
      const area = runs.find((run) => run.text === 'Turned')?.area;
      if (!area) throw new Error('Text not found');
      return { ...area, right: area.x + area.width, bottom: area.y + area.height };
    };
    // 90: the text goes down, its top on the right, at `at`.
    const down = await areaAt(90);
    expect(down.height).toBeGreaterThan(down.width);
    expect(down.y).toBeGreaterThan(195);
    expect(down.right).toBeLessThan(205);
    // -90: the text goes up.
    const up = await areaAt(-90);
    expect(up.height).toBeGreaterThan(up.width);
    expect(up.bottom).toBeLessThan(205);
    expect(up.x).toBeGreaterThan(195);
  });

  it('turns image watermarks clockwise', async () => {
    const top = await pdf(await samplePdf({ pages: 1, size: [40, 40] }))
      .addShape({
        shape: { type: 'rectangle', x: 0, y: 0, width: 40, height: 40 },
        fill: '#0000ff',
      })
      .addShape({
        shape: { type: 'rectangle', x: 0, y: 0, width: 40, height: 20 },
        fill: '#ff0000',
      })
      .toImages({ dpi: 72 });
    const image = top[0]?.bytes ?? new Uint8Array();
    const out = await pdf(await square())
      .watermark({ image, width: 40, opacity: 1, rotate: 90 })
      .save();
    const [page] = await render(out);
    if (!page) throw new Error('No page');
    // The red top half is now on the right.
    expect(isRed(rgbAt(page, 60, 50))).toBe(true);
    expect(isBlue(rgbAt(page, 40, 50))).toBe(true);
  });

  it('text watermarks rise to the right by default', async () => {
    const input = await samplePdf({ pages: 1, size: [400, 400] });
    const options = { text: 'RISING', opacity: 1 } as const;
    const out = await pdf(input).watermark(options).save({ deterministic: true });
    const same = await pdf(input)
      .watermark({ ...options, rotate: -45 })
      .save({ deterministic: true });
    expect(out).toEqual(same);
    const [page] = await render(out);
    if (!page) throw new Error('No page');
    expect(anyInk(page, 110, 250, 150, 290)).toBe(true);
    expect(anyInk(page, 250, 110, 290, 150)).toBe(true);
    expect(anyInk(page, 250, 250, 290, 290)).toBe(false);
  });
});

describe('pageNumbers', () => {
  it('numbers every page by default', async () => {
    const out = await pdf(await samplePdf({ pages: 3 }))
      .pageNumbers({ format: 'Page {page} of {total}' })
      .save();
    expect(shownText(await pageContent(out, 2))).toEqual(['Page p2', 'Page 2 of 3']);
  });

  it('starts at start on the first selected page', async () => {
    const out = await pdf(await samplePdf({ pages: 3 }))
      .pageNumbers({ pages: '2-3', start: 10, format: '{page}/{total}' })
      .save();
    expect(shownText(await pageContent(out, 1))).toEqual(['Page p1']);
    expect(shownText(await pageContent(out, 2))).toEqual(['Page p2', '10/11']);
    expect(shownText(await pageContent(out, 3))).toEqual(['Page p3', '11/11']);
  });
});

describe('bates', () => {
  /** The identifier stamped on each page (the last text drawn). */
  async function stamps(bytes: Uint8Array): Promise<(string | undefined)[]> {
    const { pages } = await pdf(bytes).info();
    return Promise.all(
      pages.map(async ({ number }) => shownText(await pageContent(bytes, number)).at(-1)),
    );
  }

  it('numbers every page from 000001, at the bottom right', async () => {
    const out = await pdf(await samplePdf({ pages: 2 }))
      .bates()
      .save();
    expect(await stamps(out)).toEqual(['000001', '000002']);
    const run = (await pdf(out).toText({ withPositions: true })).find((r) => r.text === '000002');
    if (!run) throw new Error('No number');
    // A4: 595 × 842, 36 points from the edges.
    expect(run.area.x + run.area.width).toBeGreaterThan(550);
    expect(run.area.x + run.area.width).toBeLessThan(561);
    expect(run.area.y).toBeGreaterThan(780);
    expect(run.area.y + run.area.height).toBeLessThan(812);
  });

  it('runs through merged documents, with prefix, suffix, start and digits', async () => {
    const out = await pdf(await samplePdf({ pages: 2 }))
      .merge([await samplePdf({ pages: 2 })])
      .bates({ prefix: 'ACME-', suffix: '-C', start: 98, digits: 4 })
      .save();
    expect(await stamps(out)).toEqual(['ACME-0098-C', 'ACME-0099-C', 'ACME-0100-C', 'ACME-0101-C']);
  });

  it('numbers the selected pages without gaps', async () => {
    const out = await pdf(await samplePdf({ pages: 4 }))
      .bates({ pages: [4, 2], start: 5, digits: 2 })
      .save();
    expect(await stamps(out)).toEqual(['Page p1', '05', 'Page p3', '06']);
  });

  it('warns when the numbers outgrow the digits', async () => {
    const codes: string[] = [];
    const onWarning = ({ code }: { code: string }): number => codes.push(code);
    const main = await samplePdf({ pages: 2 });
    const out = await pdf(main).bates({ start: 99, digits: 2 }).save({ onWarning });
    expect(await stamps(out)).toEqual(['99', '100']);
    expect(codes).toEqual(['BATES_DIGITS_EXCEEDED']);
    codes.length = 0;
    await pdf(main).bates({ start: 98, digits: 2 }).save({ onWarning });
    expect(codes).toEqual([]);
  });

  it('is upright in the displayed corner, whatever the page size and /Rotate', async () => {
    for (const file of ['rotated.pdf', 'mixed-sizes.pdf']) {
      const out = await pdf(await fs.readFile(corpusUrl(file)))
        .bates({ prefix: 'X' })
        .save();
      for (const page of await render(out)) {
        // `X000001` is 48 points wide, and ends 36 points from the right and bottom edges.
        const { width, height } = page;
        expect(anyInk(page, width - 84, height - 48, width - 76, height - 36)).toBe(true);
        expect(anyInk(page, width - 46, height - 48, width - 37, height - 36)).toBe(true);
        expect(anyInk(page, width - 35, 0, width - 1, height - 1)).toBe(false);
        expect(anyInk(page, 0, height - 35, width - 1, height - 1)).toBe(false);
      }
    }
  });

  it('rejects line breaks, negative numbers and characters the font lacks', async () => {
    const main = await samplePdf({ pages: 1 });
    for (const options of [{ prefix: 'A\nB' }, { start: -1 }, { digits: 0 }, { prefix: '→' }]) {
      expect((await rejection(pdf(main).bates(options).save())).code).toMatch(/^INVALID_/);
    }
  });
});

describe('headerFooter', () => {
  it('fills the placeholders', async () => {
    const out = await pdf(await samplePdf({ pages: 2, title: 'Report' }))
      .headerFooter({
        header: { left: '{title}', right: '{date}' },
        footer: { center: '{page} / {total}' },
      })
      .save();
    const [title, date, numbers] = shownText(await pageContent(out, 2)).slice(1);
    expect(title).toBe('Report');
    expect(date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(numbers).toBe('2 / 2');
  });
});
