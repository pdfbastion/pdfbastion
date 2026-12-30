/** PNG files put in a PDF without being decoded: same pixels, smaller files. */
import { PDFDocument, PDFName, PDFRawStream } from '@cantoo/pdf-lib';
import { describe, expect, it } from 'vitest';

import { encodeImage, type RgbaImage } from './engines/image/codecs.ts';
import { encodeBlackAndWhite, readPngPixels } from './engines/image/png.ts';
import { decodePng } from './golden/golden.ts';
import { fromImages, pdf } from './index.ts';

const WIDTH = 13;
const HEIGHT = 9;
const PALETTE = [255, 0, 0, 0, 160, 0, 0, 0, 255, 250, 240, 10];

interface Kind {
  readonly color: number;
  readonly bits: number;
  readonly palette?: readonly number[];
  readonly extra?: readonly [type: string, data: Uint8Array];
  readonly interlace?: number;
}

function concat(...parts: readonly Uint8Array[]): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(parts.flatMap((part) => [...part]));
}

function uint32(value: number): Uint8Array {
  return Uint8Array.of(value >>> 24, value >>> 16, value >>> 8, value);
}

/** Without a real checksum: ours is that of the pixels. */
function chunk(type: string, data: Uint8Array): Uint8Array {
  return concat(uint32(data.length), new TextEncoder().encode(type), data, uint32(0));
}

async function deflate(bytes: Uint8Array<ArrayBuffer>): Promise<Uint8Array> {
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** A PNG file with the samples given for each pixel, its rows filtered with `Sub` every other time. */
async function pngFile(
  { color, bits, palette, extra, interlace = 0 }: Kind,
  sample: (x: number, y: number, channel: number) => number,
  filter?: number,
): Promise<Uint8Array> {
  const channels = color === 2 ? 3 : color === 6 ? 4 : 1;
  const pixel = Math.max(1, (channels * bits) / 8);
  const size = Math.ceil((WIDTH * channels * bits) / 8);
  const rows = Array.from({ length: HEIGHT }, (_, y) => {
    const row = new Uint8Array(size);
    for (let i = 0; i < WIDTH * channels; i += 1) {
      const value = sample(Math.floor(i / channels), y, i % channels);
      if (bits === 16) row.set([value, value], i * 2);
      else row[Math.floor((i * bits) / 8)]! |= value << (8 - bits - ((i * bits) % 8));
    }
    const sub = y % 2 === 1;
    const filtered = sub ? row.map((v, i) => v - (i >= pixel ? row[i - pixel]! : 0)) : row;
    return concat(Uint8Array.of(filter ?? (sub ? 1 : 0)), filtered);
  });
  const header = concat(uint32(WIDTH), uint32(HEIGHT), Uint8Array.of(bits, color, 0, 0, interlace));
  const data = await deflate(concat(...rows));
  return concat(
    Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a),
    chunk('IHDR', header),
    ...(palette ? [chunk('PLTE', Uint8Array.from(palette))] : []),
    ...(extra ? [chunk(...extra)] : []),
    // In two parts, as encoders do with large files.
    chunk('IDAT', data.subarray(0, 5)),
    chunk('IDAT', data.subarray(5)),
    chunk('IEND', new Uint8Array()),
  );
}

const stripes = (max: number) => (x: number, y: number) => (y < 4 ? 0 : x % 2 === 0 ? max : 1);

/** The images of a PDF, as pdf-lib reads them. */
async function images(bytes: Uint8Array): Promise<PDFRawStream[]> {
  const doc = await PDFDocument.load(bytes);
  return doc.context
    .enumerateIndirectObjects()
    .map(([, object]) => object)
    .filter(
      (object): object is PDFRawStream =>
        object instanceof PDFRawStream &&
        object.dict.lookup(PDFName.of('Subtype')) === PDFName.of('Image'),
    );
}

/** The pixels of the only image of the page, drawn at its own size. */
async function drawn(png: Uint8Array): Promise<number[][]> {
  const bytes = await fromImages([png]).save();
  const [page] = await pdf(bytes).toImages({ dpi: 96, format: 'png' });
  const { data, width, height } = await decodePng(page!.bytes);
  expect([width, height]).toEqual([WIDTH, HEIGHT]);
  return Array.from({ length: width * height }, (_, i) => [...data.subarray(i * 4, i * 4 + 3)]);
}

describe('PNG pixels', () => {
  const KINDS: [string, Kind, (value: number, channel: number) => number][] = [
    ['black and white', { color: 0, bits: 1 }, (v) => v * 255],
    ['4 grays', { color: 0, bits: 2 }, (v) => v * 85],
    ['16 grays', { color: 0, bits: 4 }, (v) => v * 17],
    ['gray', { color: 0, bits: 8 }, (v) => v],
    ['colors', { color: 2, bits: 8 }, (v) => v],
    ['a palette', { color: 3, bits: 2, palette: PALETTE }, (v, c) => PALETTE[v * 3 + c]!],
    ['a large palette', { color: 3, bits: 8, palette: PALETTE }, (v, c) => PALETTE[v * 3 + c]!],
  ];

  it.each(KINDS)('are stored as they are, and look the same: %s', async (_, kind, value) => {
    const sample = stripes(kind.palette ? 3 : 2 ** kind.bits - 1);
    const png = await pngFile(kind, sample);
    const pixels = await readPngPixels(png);
    expect(pixels).toMatchObject({ width: WIDTH, height: HEIGHT, bits: kind.bits });
    const [image, ...others] = await images(await fromImages([png]).save());
    expect(others).toEqual([]);
    expect(image?.contents).toEqual(pixels?.data);
    expect(await drawn(png)).toEqual(
      Array.from({ length: WIDTH * HEIGHT }, (__, i) =>
        [0, 1, 2].map((c) => value(sample(i % WIDTH, Math.floor(i / WIDTH)), c)),
      ),
    );
  });

  it.each<[string, Kind]>([
    ['16 bits', { color: 0, bits: 16 }],
    ['transparency', { color: 6, bits: 8 }],
    ['a transparent color', { color: 0, bits: 8, extra: ['tRNS', Uint8Array.of(0, 1)] }],
    ['interlaced', { color: 0, bits: 8, interlace: 1 }],
    ['no palette', { color: 3, bits: 8 }],
  ])('are decoded otherwise: %s', async (_, kind) => {
    expect(await readPngPixels(await pngFile(kind, stripes(200)))).toBeUndefined();
  });

  it('are checked to the end', async () => {
    const gray: Kind = { color: 0, bits: 8 };
    const good = await pngFile(gray, stripes(200));
    expect(await readPngPixels(good)).toBeDefined();
    expect(await readPngPixels(await pngFile(gray, stripes(200), 5))).toBeUndefined();
    // Hardly compressed: decoding it makes a smaller document.
    const noise = (x: number, y: number): number =>
      Math.floor(Math.abs(Math.sin(x * 12.9 + y * 78.2) * 43758) % 251);
    expect(await readPngPixels(await pngFile(gray, noise))).toBeUndefined();
    // Without its end, with a byte changed, and with more or fewer rows than announced.
    expect(await readPngPixels(good.subarray(0, -20))).toBeUndefined();
    const changed = good.slice();
    changed[changed.length - 17]! ^= 0xff;
    expect(await readPngPixels(changed)).toBeUndefined();
    for (const height of [HEIGHT - 1, HEIGHT + 1]) {
      const other = good.slice();
      other[23] = height;
      expect(await readPngPixels(other)).toBeUndefined();
    }
  });

  it('can be read by the other operations', async () => {
    const palette = await pngFile({ color: 3, bits: 2, palette: PALETTE }, stripes(3));
    const bytes = await pdf(await fromImages([palette]).save())
      .rotate({ degrees: 90 })
      .save();
    expect(await pdf(bytes).extractImages()).toHaveLength(1);
  });
});

describe('encodeBlackAndWhite', () => {
  function image(width: number, height: number, value: (i: number) => number): RgbaImage {
    const data = new Uint8ClampedArray(width * height * 4);
    for (let i = 0; i < width * height; i += 1)
      data.set([value(i), value(i), value(i), 255], i * 4);
    return { data, width, height };
  }

  it('gives a small file with the same pixels', async () => {
    const source = image(1000, 700, (i) => (Math.floor(i / 37) % 3 === 0 ? 0 : 255));
    const png = await encodeBlackAndWhite(source);
    expect(png?.length).toBeLessThan((await encodeImage(source, 'png', 100)).length / 2);
    const back = await decodePng(png!);
    expect(back.width).toBe(1000);
    expect(back.data.every((value, i) => value === source.data[i])).toBe(true);
  });

  it('leaves gray, color and transparency alone', async () => {
    expect(await encodeBlackAndWhite(image(8, 8, (i) => (i === 63 ? 254 : 0)))).toBeUndefined();
    const color = image(8, 8, () => 255);
    color.data[1] = 0;
    expect(await encodeBlackAndWhite(color)).toBeUndefined();
    const transparent = image(8, 8, () => 0);
    transparent.data[3] = 0;
    expect(await encodeBlackAndWhite(transparent)).toBeUndefined();
  });
});
