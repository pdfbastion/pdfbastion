/**
 * `compress` through the public pipeline: images re-encoded and downsampled, masks and
 * unsupported images left alone, unused objects dropped, pages that look the same.
 */
import { PDFDocument, PDFName, PDFNumber, PDFRawStream, type PDFRef } from '@cantoo/pdf-lib';
import {
  fromImages,
  isPdfBastionError,
  openDocument,
  pdf,
  type PdfBastionError,
  type PdfBastionWarning,
  use,
} from '@pdfbastion/core';
import { encodeImage, encodeJpeg, type RgbaImage } from '@pdfbastion/core/internal/pdf-lib';
import { loadPdf, samplePdf } from '@pdfbastion/test-utils';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { decodePng } from '../../core/src/golden/golden.ts';
import { shutdownWorkerPool } from '../../core/src/runtime/run.ts';
import { downsample } from './compress.ts';
import { optimizePlugin } from './index.ts';

beforeAll(() => {
  use(optimizePlugin);
});

afterAll(async () => {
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

/** A photo-like image: smooth gradients with fine, deterministic noise. */
function photo(width: number, height: number, gray = false): RgbaImage {
  const data = new Uint8ClampedArray(width * height * 4);
  let seed = 7;
  const noise = (): number => {
    seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
    return (seed / 2_147_483_648) * 24;
  };
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const r = (x * 255) / width + noise();
      const g = gray ? r : (y * 255) / height + noise();
      const b = gray ? r : 128 + 60 * Math.sin(x / 40) * Math.cos(y / 50);
      data.set([r, g, b, 255], i);
    }
  }
  return { data, width, height };
}

/** Image XObjects of a document, by reference. */
function images(doc: PDFDocument): [PDFRef, PDFRawStream][] {
  return doc.context
    .enumerateIndirectObjects()
    .filter(
      (entry): entry is [PDFRef, PDFRawStream] =>
        entry[1] instanceof PDFRawStream &&
        entry[1].dict.get(PDFName.of('Subtype')) === PDFName.of('Image'),
    );
}

function entry(stream: PDFRawStream, key: string): string | number | undefined {
  const value = stream.dict.lookup(PDFName.of(key));
  if (value instanceof PDFNumber) return value.asNumber();
  if (value instanceof PDFName) return value.decodeText();
  return undefined;
}

/** Share of pixels whose channels differ by more than `threshold` between two renders. */
async function renderDiff(a: Uint8Array, b: Uint8Array, threshold: number): Promise<number> {
  const render = async (bytes: Uint8Array) => {
    await using doc = await openDocument(bytes);
    return decodePng((await (await doc.getPage(1)).render({ dpi: 36 })).bytes);
  };
  const [x, y] = [await render(a), await render(b)];
  expect([x.width, x.height]).toEqual([y.width, y.height]);
  let different = 0;
  for (let i = 0; i < x.data.length; i += 4) {
    for (let c = 0; c < 3; c++) {
      if (Math.abs((x.data[i + c] ?? 0) - (y.data[i + c] ?? 0)) > threshold) {
        different++;
        break;
      }
    }
  }
  return different / (x.width * x.height);
}

/**
 * A landscape A4 page (the orientation follows the image) showing a 2400×1800 JPEG, quality 95,
 * over 794 pt inside the margins: about 218 dpi.
 */
const photoPdfs = new Map<boolean, Promise<Uint8Array>>();
function photoPdf(gray = false): Promise<Uint8Array> {
  let made = photoPdfs.get(gray);
  if (!made) {
    made = encodeJpeg(photo(2400, 1800, gray), 95, gray).then((jpeg) =>
      fromImages([jpeg], { pageSize: 'A4' }).save(),
    );
    photoPdfs.set(gray, made);
  }
  return made;
}

/** Image work is CPU-bound: shared CI runners are several times slower than a laptop. */
const TIMEOUT_MS = 30_000;

describe('compress', { timeout: TIMEOUT_MS }, () => {
  beforeAll(async () => {
    // Generate the shared fixtures and load the codecs once, outside the tests' own time.
    await Promise.all([photoPdf(), photoPdf(true)]);
  }, 60_000);

  it('downsamples a JPEG to the preset resolution and keeps the page looking the same', async () => {
    const input = await photoPdf();
    const out = await pdf(input).compress().save();
    expect(out.length).toBeLessThan(input.length / 2);
    const [[, image] = []] = images(await loadPdf(out));
    expect(image && entry(image, 'Filter')).toBe('DCTDecode');
    // Balanced targets 150 dpi: 794 pt is 1654 px.
    expect(image && entry(image, 'Width')).toBeGreaterThan(1630);
    expect(image && entry(image, 'Width')).toBeLessThan(1680);
    // Width and height are scaled alike (each rounded on its own).
    const width = Number(image && entry(image, 'Width'));
    const height = Number(image && entry(image, 'Height'));
    expect(Math.abs(height - (width * 1800) / 2400)).toBeLessThanOrEqual(1);
    expect(await renderDiff(input, out, 24)).toBeLessThan(0.01);
  });

  it('keeps the resolution under the target and follows the options', async () => {
    const input = await photoPdf();
    const light = await pdf(input).compress({ level: 'light' }).save();
    const [[, kept] = []] = images(await loadPdf(light));
    expect(kept && entry(kept, 'Width')).toBe(2400);
    expect(light.length).toBeLessThan(input.length);
    const custom = await pdf(input).compress({ imageDpi: 72, imageQuality: 40 }).save();
    const [[, small] = []] = images(await loadPdf(custom));
    expect(small && entry(small, 'Width')).toBeGreaterThan(780);
    expect(small && entry(small, 'Width')).toBeLessThan(810);
    const strong = await pdf(input).compress({ level: 'strong' }).save();
    expect(strong.length).toBeLessThan(
      (await pdf(input).compress({ level: 'balanced' }).save()).length,
    );
  });

  it('writes gray images as one-channel JPEGs', async () => {
    const input = await photoPdf(true);
    const out = await pdf(input).compress().save();
    const [[, image] = []] = images(await loadPdf(out));
    expect(image && entry(image, 'ColorSpace')).toBe('DeviceGray');
    // SOF component count.
    const bytes = image?.getContents() ?? new Uint8Array();
    const sof = bytes.findIndex(
      (b, i) => b === 0xff && [0xc0, 0xc2].includes(bytes[i + 1] ?? 0) && i > 1,
    );
    expect(bytes[sof + 9]).toBe(1);
  });

  it('turns Flate images into JPEG above light, and leaves their soft masks lossless', async () => {
    const pixels = photo(800, 600);
    // A transparent band: the PNG gets an alpha channel, embedded as a soft mask.
    for (let i = 3; i < pixels.data.length; i += 4) if (i % 1000 < 40) pixels.data[i] = 0;
    const png = await encodeImage(pixels, 'png', 100);
    const input = await fromImages([png], { pageSize: 'A4' }).save();
    const before = images(await loadPdf(input));
    expect(before).toHaveLength(2);
    const light = await pdf(input).compress({ level: 'light' }).save();
    expect(images(await loadPdf(light)).map(([, s]) => entry(s, 'Filter'))).toEqual([
      'FlateDecode',
      'FlateDecode',
    ]);
    const out = await pdf(input).compress().save();
    const after = images(await loadPdf(out));
    const color = after.find(([, s]) => s.dict.has(PDFName.of('SMask')));
    const mask = after.find(([, s]) => !s.dict.has(PDFName.of('SMask')));
    expect(color && entry(color[1], 'Filter')).toBe('DCTDecode');
    expect(mask && entry(mask[1], 'Filter')).toBe('FlateDecode');
    expect(out.length).toBeLessThan(input.length);
  });

  it('decodes Flate images with PNG predictors', async () => {
    const width = 600;
    const height = 400;
    const pixels = photo(width, height);
    // Rows filtered with "Up" (2): each byte minus the one above.
    const rows = new Uint8Array((width * 3 + 1) * height);
    for (let y = 0; y < height; y++) {
      rows[y * (width * 3 + 1)] = 2;
      for (let x = 0; x < width * 3; x++) {
        const at = (p: number, yy: number): number =>
          pixels.data[(yy * width + Math.floor(p / 3)) * 4 + (p % 3)] ?? 0;
        const above = y > 0 ? at(x, y - 1) : 0;
        rows[y * (width * 3 + 1) + 1 + x] = (at(x, y) - above) & 0xff;
      }
    }
    const doc = await PDFDocument.create({ updateMetadata: false });
    const page = doc.addPage([300, 200]);
    const image = doc.context.flateStream(rows, {
      Type: 'XObject',
      Subtype: 'Image',
      Width: width,
      Height: height,
      ColorSpace: 'DeviceRGB',
      BitsPerComponent: 8,
      DecodeParms: { Predictor: 12, Colors: 3, Columns: width },
    });
    const ref = doc.context.register(image);
    page.node.setXObject(PDFName.of('Im0'), ref);
    page.node.set(
      PDFName.of('Contents'),
      doc.context.register(doc.context.stream('q 300 0 0 200 0 0 cm /Im0 Do Q')),
    );
    const input = await doc.save();
    const out = await pdf(input).compress().save();
    const [[, compressed] = []] = images(await loadPdf(out));
    expect(compressed && entry(compressed, 'Filter')).toBe('DCTDecode');
    expect(compressed?.dict.has(PDFName.of('DecodeParms'))).toBe(false);
    expect(await renderDiff(input, out, 24)).toBeLessThan(0.01);
  });

  it('leaves images it cannot rewrite exactly', async () => {
    const doc = await PDFDocument.create({ updateMetadata: false });
    const page = doc.addPage([100, 100]);
    const cmyk = doc.context.register(
      doc.context.flateStream(new Uint8Array(400 * 400 * 4).fill(90), {
        Type: 'XObject',
        Subtype: 'Image',
        Width: 400,
        Height: 400,
        ColorSpace: 'DeviceCMYK',
        BitsPerComponent: 8,
      }),
    );
    const decoded = doc.context.register(
      doc.context.flateStream(new Uint8Array(400 * 400 * 3).fill(30), {
        Type: 'XObject',
        Subtype: 'Image',
        Width: 400,
        Height: 400,
        ColorSpace: 'DeviceRGB',
        BitsPerComponent: 8,
        Decode: [1, 0, 1, 0, 1, 0],
      }),
    );
    page.node.setXObject(PDFName.of('A'), cmyk);
    page.node.setXObject(PDFName.of('B'), decoded);
    page.node.set(
      PDFName.of('Contents'),
      doc.context.register(
        doc.context.stream('q 50 0 0 50 0 0 cm /A Do Q q 50 0 0 50 50 50 cm /B Do Q'),
      ),
    );
    const out = await pdf(await doc.save())
      .compress({ level: 'strong' })
      .save();
    expect(images(await loadPdf(out)).map(([, s]) => entry(s, 'Filter'))).toEqual([
      'FlateDecode',
      'FlateDecode',
    ]);
  });

  it('follows images into form XObjects', async () => {
    const jpeg = await encodeJpeg(photo(1200, 1200), 95, false);
    const doc = await PDFDocument.create({ updateMetadata: false });
    const embedded = await doc.embedJpg(jpeg);
    const page = doc.addPage([300, 300]);
    // A form drawn at a quarter of its size, which draws the image over 400 pt: 100 pt on the
    // page, so 864 dpi.
    const form = doc.context.register(
      doc.context.stream('q 400 0 0 400 0 0 cm /Im Do Q', {
        Type: 'XObject',
        Subtype: 'Form',
        BBox: [0, 0, 400, 400],
        Matrix: [0.25, 0, 0, 0.25, 0, 0],
        Resources: { XObject: { Im: embedded.ref } },
      }),
    );
    page.node.setXObject(PDFName.of('Fm'), form);
    page.node.set(PDFName.of('Contents'), doc.context.register(doc.context.stream('/Fm Do')));
    const out = await pdf(await doc.save())
      .compress()
      .save();
    const [[, image] = []] = images(await loadPdf(out));
    // 100 pt at 150 dpi: about 208 px.
    expect(image && entry(image, 'Width')).toBeGreaterThan(190);
    expect(image && entry(image, 'Width')).toBeLessThan(230);
  });

  it('drops unused objects and keeps documents without images valid', async () => {
    const doc = await PDFDocument.load(await samplePdf({ pages: 2 }));
    const unused = doc.context.register(doc.context.obj({ Unused: true }));
    const input = await doc.save();
    const out = await pdf(input).compress().save();
    const result = await loadPdf(out);
    expect(result.getPageCount()).toBe(2);
    expect(result.context.lookup(unused)).toBeUndefined();
    const incremental = await pdf(input).compress().save({ incremental: true });
    expect(incremental.subarray(0, input.length)).toEqual(input);
  });

  it('compresses images added by earlier steps', async () => {
    const jpeg = await encodeJpeg(photo(1200, 900), 95, false);
    const warnings: PdfBastionWarning[] = [];
    const out = await pdf(await samplePdf({ pages: 1 }))
      .addImage({ image: jpeg, at: { x: 0, y: 0, width: 150 } })
      .compress()
      .save({ onWarning: (warning) => warnings.push(warning) });
    const [[, image] = []] = images(await loadPdf(out));
    // 150 pt at 150 dpi: 312 px.
    expect(image && entry(image, 'Width')).toBeGreaterThan(300);
    expect(image && entry(image, 'Width')).toBeLessThan(325);
    expect(warnings).toEqual([]);
  });

  it('rejects invalid options', async () => {
    const input = await samplePdf({ pages: 1 });
    const error = await rejection(pdf(input).compress({ imageQuality: 0 }).save());
    expect(error.code).toBe('INVALID_ARGUMENT');
    expect(
      (
        await rejection(
          pdf(input)
            .compress({ level: 'max' as 'strong' })
            .save(),
        )
      ).code,
    ).toBe('INVALID_ARGUMENT');
  });
});

describe('downsample', () => {
  it('averages the source area of each pixel', () => {
    // 4×1 → 2×1: (0, 100) → 50 and (200, 255) → 228.
    const data = new Uint8ClampedArray([
      0, 0, 0, 255, 100, 100, 100, 255, 200, 0, 0, 255, 255, 0, 0, 255,
    ]);
    const out = downsample({ data, width: 4, height: 1 }, 2, 1);
    expect([...out.data]).toEqual([50, 50, 50, 255, 228, 0, 0, 255]);
    // 3 → 2: each output pixel covers 1.5 source pixels.
    const three = new Uint8ClampedArray([0, 0, 0, 255, 90, 90, 90, 255, 180, 180, 180, 255]);
    expect([...downsample({ data: three, width: 3, height: 1 }, 2, 1).data]).toEqual([
      30, 30, 30, 255, 150, 150, 150, 255,
    ]);
  });
});
