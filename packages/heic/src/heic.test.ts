import { beforeAll, describe, expect, it } from 'vitest';

import { configure, fromImages, isPdfBastionError, pdf, use } from '@pdfbastion/core';
import { decodeJpeg } from '@pdfbastion/core/internal/pdf-lib';

import { colorSpace } from './color.ts';
import { convertPhotos } from './convert.ts';
import { heicPlugin } from './index.ts';

// Node only: a variable keeps the browser type check from resolving the module.
const fsModule = 'node:fs/promises';
const { readFile } = (await import(fsModule)) as {
  readFile: (url: URL) => Promise<Uint8Array>;
};

/** Red, green, blue and gray quarters, 240 × 160, except when the name says otherwise. */
const fixture = async (name: string): Promise<Uint8Array> =>
  new Uint8Array(await readFile(new URL(`fixtures/${name}.heic`, import.meta.url)));

const RED = [200, 40, 40];
const GREEN = [40, 160, 60];
const BLUE = [50, 70, 190];
const GRAY = [128, 128, 128];

const context = { signal: new AbortController().signal, warn: () => undefined };

/** Colors in the middle of the quarters: top left, top right, bottom left, bottom right. */
async function quarters(photo: Uint8Array): Promise<{ size: number[]; colors: number[][] }> {
  const [bytes = new Uint8Array()] = await convertPhotos([photo], context);
  const { data, width, height } = await decodeJpeg(bytes);
  const colors = [0.25, 0.75].flatMap((y) =>
    [0.25, 0.75].map((x) => {
      const i = (Math.floor(y * height) * width + Math.floor(x * width)) * 4;
      return [...data.subarray(i, i + 3)];
    }),
  );
  return { size: [width, height], colors };
}

function expectColors(actual: number[][], expected: number[][]): void {
  const gap = Math.max(
    ...actual.flatMap((color, i) =>
      color.map((value, c) => Math.abs(value - (expected[i]?.[c] ?? NaN))),
    ),
  );
  expect(gap, JSON.stringify(actual)).toBeLessThanOrEqual(4);
}

async function rejection(promise: Promise<unknown>): Promise<{ code: string; message: string }> {
  try {
    await promise;
  } catch (error) {
    if (isPdfBastionError(error)) return { code: error.code, message: error.message };
    throw error;
  }
  throw new Error('Expected a rejection.');
}

beforeAll(() => {
  use(heicPlugin);
});

describe.each([true, false])('heicPlugin (workers: %s)', (enabled) => {
  beforeAll(() => {
    configure({ workers: { enabled } });
  });

  it('gives the colors of a Display P3 photo in sRGB', async () => {
    const photo = await fixture('display-p3');
    expect(colorSpace(photo)).toBeDefined();
    const { size, colors } = await quarters(photo);
    expect(size).toEqual([240, 160]);
    expectColors(colors, [RED, GREEN, BLUE, GRAY]);
  });

  it('turns a photo upright', async () => {
    const { size, colors } = await quarters(await fixture('turned'));
    expect(size).toEqual([160, 240]);
    expectColors(colors, [BLUE, RED, GRAY, GREEN]);
  });

  it('makes a PDF from photos, in their order, next to other images', async () => {
    const [photo, transparent, turned] = await Promise.all(
      ['display-p3', 'transparent', 'turned'].map(fixture),
    );
    if (!photo || !transparent || !turned) throw new Error('No fixtures');
    const [jpeg = new Uint8Array()] = await convertPhotos([photo], context);
    const before = photo.slice();
    const { pages } = await pdf(await fromImages([photo, jpeg, turned, transparent]).save()).info();
    expect(pages.map(({ width, height }) => (width > height ? 'landscape' : 'portrait'))).toEqual([
      'landscape',
      'landscape',
      'portrait',
      'landscape',
    ]);
    expect(photo).toEqual(before);
  });

  it('keeps transparent areas', async () => {
    const [bytes] = await convertPhotos([await fixture('transparent')], context);
    expect([...(bytes?.subarray(1, 4) ?? [])]).toEqual([0x50, 0x4e, 0x47]);
  });

  it('is there for the images of other operations', async () => {
    const input = await fromImages([await fixture('display-p3')]).save();
    const stamped = await pdf(input)
      .addImage({ image: await fixture('turned'), at: { x: 10, y: 10, width: 40 } })
      .extractImages();
    expect(stamped).toHaveLength(2);
  });

  it('refuses a file that is cut or empty of pictures', async () => {
    const photo = await fixture('display-p3');
    for (const broken of [photo.subarray(0, 200), photo.subarray(0, photo.length - 300)]) {
      expect(await rejection(fromImages([broken]).save())).toMatchObject({ code: 'INVALID_INPUT' });
    }
  });

  it('stops when it is aborted', async () => {
    const photo = await fixture('display-p3');
    const controller = new AbortController();
    const run = fromImages(Array.from({ length: 30 }, () => photo)).save({
      signal: controller.signal,
    });
    setTimeout(() => {
      controller.abort();
    }, 5);
    expect(await rejection(run)).toMatchObject({ code: 'ABORTED' });
  });

  it('counts in limits.timeoutMs', async () => {
    const photo = await fixture('display-p3');
    configure({ limits: { timeoutMs: 1 } });
    try {
      const run = fromImages(Array.from({ length: 30 }, () => photo)).save();
      expect(await rejection(run)).toMatchObject({ code: 'LIMIT_EXCEEDED' });
    } finally {
      configure({ limits: { timeoutMs: undefined } });
    }
  });
});

describe('colorSpace', () => {
  const box = (type: string, body: number[]): Uint8Array => {
    const bytes = new Uint8Array(40 + body.length);
    new DataView(bytes.buffer).setUint32(8, 12 + body.length);
    bytes.set(new TextEncoder().encode(`colr${type}`), 12);
    bytes.set(body, 20);
    return bytes;
  };

  it('reads the primaries of a color box', () => {
    expect(colorSpace(box('nclx', [0, 12, 0, 13, 0, 6, 128]))).toBeDefined();
    expect(colorSpace(box('nclx', [0, 1, 0, 13, 0, 6, 128]))).toBeUndefined();
  });

  it('leaves the colors alone when the profile cannot be read', () => {
    expect(colorSpace(box('prof', [1, 2, 3]))).toBeUndefined();
    expect(colorSpace(new Uint8Array(3))).toBeUndefined();
  });
});
