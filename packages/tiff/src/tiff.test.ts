import { configure, fromImages, isPdfBastionError, pdf, use } from '@pdfbastion/core';
import { decodeJpeg } from '@pdfbastion/core/internal/pdf-lib';
import { beforeAll, describe, expect, it } from 'vitest';

import { convertTiffs } from './convert.ts';
import { isTiff, readDirectories } from './directories.ts';
import { tiffPlugin } from './index.ts';

// Node only: a variable keeps the browser type check from resolving the module.
const fsModule = 'node:fs/promises';
const { readFile } = (await import(fsModule)) as {
  readFile: (url: URL) => Promise<Uint8Array>;
};

const fixture = async (name: string): Promise<Uint8Array> =>
  new Uint8Array(await readFile(new URL(`fixtures/${name}.tif`, import.meta.url)));

/** Red, green, blue and gray quarters, 240 × 160. */
const QUARTERS = [
  [200, 40, 40],
  [40, 160, 60],
  [50, 70, 190],
  [128, 128, 128],
];

const context = { signal: new AbortController().signal, warn: () => undefined };

async function rejection(promise: Promise<unknown>): Promise<{ code: string; message: string }> {
  try {
    await promise;
  } catch (error) {
    if (isPdfBastionError(error)) return { code: error.code, message: error.message };
    throw error;
  }
  throw new Error('Expected a rejection.');
}

/** An uncompressed file in gray, 4 × 4 pixels a page. `tags` are added to those of each page. */
function tiff(pages: readonly Readonly<Record<number, number>>[], big = false): Uint8Array {
  const count = (tags: object): number => Object.keys(tags).length;
  const base = { 256: 4, 257: 4, 258: 8, 259: 1, 262: 1, 273: 8, 277: 1, 278: 4, 279: 16 };
  const all = pages.map((tags) => ({ ...base, ...tags }));
  const size = 24 + all.reduce((sum, tags) => sum + 6 + count(tags) * 12, 0);
  const bytes = new Uint8Array(size).fill(200, 8, 24);
  const view = new DataView(bytes.buffer);
  if (big) {
    view.setUint32(0, 0x4d4d002a);
  } else view.setUint32(0, 0x49492a00);
  view.setUint32(4, 24, !big);
  let at = 24;
  all.forEach((tags, i) => {
    view.setUint16(at, count(tags), !big);
    at += 2;
    for (const [tag, value] of Object.entries(tags)) {
      view.setUint16(at, Number(tag), !big);
      view.setUint16(at + 2, 4, !big);
      view.setUint32(at + 4, 1, !big);
      view.setUint32(at + 8, value, !big);
      at += 12;
    }
    view.setUint32(at, i === all.length - 1 ? 0 : at + 4, !big);
    at += 4;
  });
  return bytes;
}

beforeAll(() => {
  use(tiffPlugin);
});

describe.each([true, false])('tiffPlugin (workers: %s)', (enabled) => {
  beforeAll(() => {
    configure({ workers: { enabled } });
  });

  it('makes a page of each page of a fax, in order', async () => {
    const warnings: string[] = [];
    const scan = await fixture('fax');
    const before = scan.slice();
    const bytes = await fromImages([scan]).save({ onWarning: ({ code }) => warnings.push(code) });
    expect(warnings).toEqual([]);
    expect(scan).toEqual(before);
    const pages = await pdf(bytes).toImages({ dpi: 96, format: 'jpeg', quality: 100 });
    // As many black bars as the number of the page.
    const bars = await Promise.all(
      pages.map(async (page) => {
        const { data, width, height } = await decodeJpeg(page.bytes);
        let found = 0;
        for (let y = 1; y < height; y += 1) {
          const dark = (row: number): boolean => (data[(row * width + 100) * 4] ?? 255) < 128;
          if (dark(y) && !dark(y - 1)) found += 1;
        }
        return [width, height, found];
      }),
    );
    expect(bars).toEqual([
      [200, 280, 1],
      [200, 280, 2],
      [200, 280, 3],
    ]);
  });

  it('keeps black and white sharp, as PNG, and the rest as JPEG', async () => {
    const files = await Promise.all(['fax', 'gray', 'palette', 'lzw'].map(fixture));
    const images = await convertTiffs(files, context);
    expect(
      images.map((pages) => pages.map((bytes) => (bytes[0] === 0x89 ? 'png' : 'jpeg'))),
    ).toEqual([['png', 'png', 'png'], ['jpeg', 'jpeg'], ['png'], ['jpeg']]);
  });

  it.each(['lzw', 'jpeg', 'planes'])('gives the colors of a file: %s', async (name) => {
    const [[bytes = new Uint8Array()] = []] = await convertTiffs([await fixture(name)], context);
    const { data, width, height } = await decodeJpeg(bytes);
    expect([width, height]).toEqual([240, 160]);
    const colors = [0.25, 0.75].flatMap((y) =>
      [0.25, 0.75].map((x) => [...data.subarray((y * height * width + x * width) * 4)].slice(0, 3)),
    );
    const gap = Math.max(
      ...colors.flatMap((color, i) => color.map((v, c) => Math.abs(v - (QUARTERS[i]?.[c] ?? NaN)))),
    );
    expect(gap, JSON.stringify(colors)).toBeLessThanOrEqual(5);
  });

  it('turns a page upright', async () => {
    const { pages } = await pdf(await fromImages([await fixture('turned')]).save()).info();
    expect(pages.map(({ width, height }) => [width, height])).toEqual([[120, 180]]);
  });

  it('refuses the whole file when a page cannot be read', async () => {
    const fax = await fixture('fax');
    const damaged = [fax.subarray(0, 40), fax.subarray(0, fax.length - 60)];
    for (const bytes of damaged) {
      expect(await rejection(fromImages([bytes]).save())).toMatchObject({ code: 'INVALID_INPUT' });
    }
  });

  it('says why a CMYK file is refused', async () => {
    expect(await rejection(fromImages([await fixture('cmyk')]).save())).toEqual({
      code: 'UNSUPPORTED_FEATURE',
      message: expect.stringContaining('CMYK') as string,
    });
  });

  it('uses the first page where one image is drawn', async () => {
    const warnings: string[] = [];
    const input = await fromImages([await fixture('lzw')]).save();
    const out = await pdf(input)
      .addImage({ image: await fixture('fax'), at: { x: 10, y: 10, width: 40 } })
      .save({ onWarning: ({ code }) => warnings.push(code) });
    expect(warnings).toEqual(['IMAGE_PAGES_IGNORED']);
    expect(await pdf(out).extractImages()).toHaveLength(2);
  });

  it('stops when it is aborted', async () => {
    const fax = await fixture('fax');
    const controller = new AbortController();
    const run = fromImages(Array.from({ length: 30 }, () => fax)).save({
      signal: controller.signal,
    });
    setTimeout(() => {
      controller.abort();
    }, 5);
    expect(await rejection(run)).toMatchObject({ code: 'ABORTED' });
  });

  it('counts the pages in limits.maxPages', async () => {
    configure({ limits: { maxPages: 2 } });
    try {
      expect(await rejection(fromImages([await fixture('fax')]).save())).toMatchObject({
        code: 'LIMIT_EXCEEDED',
      });
    } finally {
      configure({ limits: { maxPages: 5000 } });
    }
  });
});

describe('readDirectories', () => {
  it('knows both byte orders', () => {
    for (const bytes of [tiff([{}, {}]), tiff([{}, {}], true)]) {
      expect(isTiff(bytes)).toBe(true);
      expect(readDirectories(bytes)).toMatchObject([
        { number: 1, width: 4, height: 4, kind: 'gray' },
        { number: 2, width: 4, height: 4, kind: 'gray' },
      ]);
    }
  });

  it('leaves out thumbnails and masks', () => {
    const pages = readDirectories(tiff([{ 254: 0 }, { 254: 1 }, { 254: 2 }, { 254: 4 }]));
    expect(pages.map(({ number }) => number)).toEqual([1, 3]);
    expect(readDirectories(tiff([{ 254: 1 }]))).toHaveLength(1);
  });

  it.each<[string, Record<number, number>]>([
    ['DNG', { 50706: 0x01040000 }],
    ['a sensor', { 262: 32803 }],
    ['ARW', { 259: 32767 }],
    ['NEF', { 254: 1, 330: 8 }],
  ])('refuses the raw file of a camera: %s', (_, tags) => {
    expect(() => readDirectories(tiff([tags]))).toThrow(/raw file of a camera/);
  });

  it('refuses BigTIFF, loops and files that are cut', () => {
    const big = tiff([{}]);
    big[2] = 43;
    expect(isTiff(big)).toBe(true);
    expect(() => readDirectories(big)).toThrow(/BigTIFF/);
    const loop = tiff([{}]);
    new DataView(loop.buffer).setUint32(loop.length - 4, 24, true);
    expect(() => readDirectories(loop)).toThrow(/damaged/);
    expect(() => readDirectories(tiff([{}]).subarray(0, 60))).toThrow(/damaged/);
  });

  it('refuses pages that are too large before decoding them', async () => {
    const { convertPages } = await import('./pages.ts');
    const huge = tiff([{ 256: 100_000, 257: 100_000 }]);
    expect(await rejection(convertPages(huge, () => Promise.resolve()))).toMatchObject({
      code: 'LIMIT_EXCEEDED',
    });
  });

  it('leaves other files alone', () => {
    expect(isTiff(new TextEncoder().encode('%PDF-1.7 and more'))).toBe(false);
    expect(isTiff(new Uint8Array([0x49, 0x49]))).toBe(false);
  });
});
