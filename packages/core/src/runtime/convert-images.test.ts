import { afterEach, describe, expect, it } from 'vitest';

import type { ImageConverter } from '../api/plugin.ts';
import { configure } from '../config.ts';
import { isPdfBastionError } from '../errors.ts';
import { fromImages, pdf } from '../index.ts';
import { encodeImage } from '../engines/image/codecs.ts';
import { convertImages } from './convert-images.ts';
import { heifFormat } from './heif.ts';
import { use } from './registry.ts';

/** A format of its own: one letter, then the width of a gray picture. */
const file = (letter: string, width: number): Uint8Array =>
  new Uint8Array([letter.charCodeAt(0), width, 0, 0]);

const calls: number[] = [];

const gray: ImageConverter = {
  format: 'GRAY',
  accepts: (bytes) => bytes.length === 4 && bytes[0] === 'G'.charCodeAt(0),
  load: () =>
    Promise.resolve((images) => {
      calls.push(images.length);
      return Promise.all(
        images.map(([, width = 1]) =>
          encodeImage(
            { data: new Uint8ClampedArray(width * 40).fill(128), width, height: 10 },
            'png',
            100,
          ),
        ),
      );
    }),
};
/** `P`, then the width of each page. */
const paged: ImageConverter = {
  format: 'PAGED',
  accepts: (bytes) => bytes[0] === 'P'.charCodeAt(0),
  load: async () => {
    const one = await gray.load();
    return (files, context) =>
      Promise.all(
        files.map(async (bytes) =>
          (
            await one(
              [...bytes.subarray(1)].map((width) => file('G', width)),
              context,
            )
          ).flat(),
        ),
      );
  },
};
const broken: ImageConverter = {
  format: 'BROKEN',
  accepts: (bytes) => bytes.length === 4 && bytes[0] === 'B'.charCodeAt(0),
  load: () => Promise.reject(new Error('No file')),
};

use({ name: 'test-images', version: '1.0.0', operations: [], images: [gray, paged, broken] });

afterEach(() => {
  calls.length = 0;
  configure({ workers: { enabled: true } });
});

describe('image converters', () => {
  it.each([true, false])('serve every operation with images (workers: %s)', async (enabled) => {
    configure({ workers: { enabled } });
    const doc = await fromImages([file('G', 20), file('G', 30)]).save();
    const stamped = await pdf(doc)
      .addImage({ image: file('G', 40), at: { x: 0, y: 0 } })
      .save();
    const { pages } = await pdf(stamped).info();
    expect(pages.map(({ width }) => width)).toEqual([15, 22.5]);
  });

  it('converts the images of a run together, and leaves the others alone', async () => {
    const other = file('X', 1);
    const out = await convertImages([file('G', 2), other, file('G', 3)]);
    expect(calls).toEqual([2]);
    expect(out[1]?.[0]).toBe(other);
    expect(out.map((images) => images.length)).toEqual([1, 1, 1]);
    expect(out[0]?.[0].length).toBeGreaterThan(4);
  });

  it.each([true, false])('give a page for each image of a file (workers: %s)', async (enabled) => {
    configure({ workers: { enabled } });
    const pages = new Uint8Array(['P'.charCodeAt(0), 20, 30, 40]);
    const warnings: string[] = [];
    const onWarning = ({ code, message }: { code: string; message: string }): void => {
      warnings.push(`${code} ${message}`);
    };
    const doc = await fromImages([file('G', 60), pages, file('G', 80)]).save({ onWarning });
    const sizes = (await pdf(doc).info()).pages.map(({ width }) => width / 0.75);
    expect(sizes).toEqual([60, 20, 30, 40, 80]);
    expect(warnings).toEqual([]);

    // One image is drawn: the first, and only one warning.
    const stamped = await pdf(doc)
      .addImage({ image: pages, at: { x: 0, y: 0 } })
      .save({ onWarning });
    expect((await pdf(stamped).info()).pageCount).toBe(5);
    expect(warnings).toEqual([
      expect.stringMatching(/^IMAGE_PAGES_IGNORED .* has 3 pages: only the first one is used/),
    ]);
  });

  it('refuse a file without images', async () => {
    const empty = new Uint8Array(['P'.charCodeAt(0)]);
    await expect(convertImages([empty])).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  });

  it('tell which format could not be loaded', async () => {
    const error: unknown = await fromImages([file('B', 1)])
      .save()
      .catch((cause: unknown) => cause);
    expect(isPdfBastionError(error) && [error.code, error.message]).toEqual([
      'ENGINE_LOAD_FAILED',
      expect.stringContaining('BROKEN'),
    ]);
  });

  it('are checked by use()', () => {
    const images = [{ format: 'X' }] as unknown as ImageConverter[];
    expect(() => {
      use({ name: 'test-bad-images', version: '1.0.0', operations: [], images });
    }).toThrow(/expects PDF Bastion plugins/);
  });
});

describe('heifFormat', () => {
  const brands = (...names: string[]): Uint8Array => {
    const bytes = new TextEncoder().encode(`....ftyp${names[0]}0000${names.slice(1).join('')}`);
    new DataView(bytes.buffer).setUint32(0, bytes.length);
    return bytes;
  };

  it('tells HEIC from AVIF, whatever the main brand', () => {
    expect(heifFormat(brands('heic', 'mif1'))).toBe('heic');
    expect(heifFormat(brands('mif1', 'heic'))).toBe('heic');
    expect(heifFormat(brands('mif1', 'miaf', 'avif'))).toBe('avif');
    expect(heifFormat(brands('avif'))).toBe('avif');
    expect(heifFormat(brands('isom', 'mp42'))).toBeUndefined();
    expect(heifFormat(new Uint8Array(3))).toBeUndefined();
  });
});
