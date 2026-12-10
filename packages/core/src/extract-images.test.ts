/**
 * `extractImages()`: JPEGs returned as they are, other images decoded to PNG, each image once.
 */
import {
  concatTransformationMatrix,
  drawObject,
  PDFDict,
  PDFDocument,
  PDFName,
  popGraphicsState,
  pushGraphicsState,
} from '@cantoo/pdf-lib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { decodePng } from './golden/golden.ts';
import { encodeImage, type RgbaImage } from './engines/image/codecs.ts';
import { pdf, runRecipe } from './index.ts';
import { shutdownWorkerPool } from './runtime/run.ts';

afterAll(async () => {
  await shutdownWorkerPool();
});

function solid(width: number, height: number, rgba: readonly number[]): RgbaImage {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < data.length; i += 4) data.set(rgba, i);
  return { data, width, height };
}

let jpeg: Uint8Array;
let input: Uint8Array;

beforeAll(async () => {
  jpeg = await encodeImage(solid(64, 48, [200, 30, 30, 255]), 'jpeg', 90);
  const png = await encodeImage(solid(40, 20, [0, 0, 255, 128]), 'png', 100);
  const icon = await encodeImage(solid(8, 8, [0, 0, 0, 255]), 'png', 100);
  const doc = await PDFDocument.create({ updateMetadata: false });
  const photo = await doc.embedJpg(jpeg);
  const translucent = await doc.embedPng(png);
  const small = await doc.embedPng(icon);
  // A CMYK image (pure cyan): decoded by PDFium to RGB.
  const cmyk = doc.context.register(
    doc.context.flateStream(
      new Uint8Array(16).map((_, i) => (i % 4 === 0 ? 255 : 0)),
      {
        Type: 'XObject',
        Subtype: 'Image',
        Width: 2,
        Height: 2,
        ColorSpace: 'DeviceCMYK',
        BitsPerComponent: 8,
      },
    ),
  );
  const first = doc.addPage([300, 300]);
  first.drawImage(photo, { x: 10, y: 10, width: 64, height: 48 });
  first.drawImage(photo, { x: 100, y: 10, width: 128, height: 96 });
  first.drawImage(translucent, { x: 10, y: 150, width: 40, height: 20 });
  first.drawImage(small, { x: 200, y: 200, width: 8, height: 8 });
  const second = doc.addPage([300, 300]);
  second.drawImage(photo, { x: 10, y: 10, width: 64, height: 48 });
  const xObjects = second.node.normalizedEntries().Resources.lookup(PDFName.of('XObject'), PDFDict);
  xObjects.set(PDFName.of('Cmyk'), cmyk);
  second.pushOperators(
    pushGraphicsState(),
    concatTransformationMatrix(20, 0, 0, 20, 150, 150),
    drawObject('Cmyk'),
    popGraphicsState(),
  );
  input = await doc.save();
});

describe('extractImages', () => {
  it('returns each image once: JPEG as is, the others as PNG', async () => {
    const files = await pdf(input).extractImages();
    expect(files.map((f) => [f.name, f.mimeType])).toEqual([
      ['page-1-image-1.jpg', 'image/jpeg'],
      ['page-1-image-2.png', 'image/png'],
      ['page-1-image-3.png', 'image/png'],
      ['page-2-image-1.png', 'image/png'],
    ]);
    expect(files[0]?.bytes).toEqual(jpeg);

    const blue = await decodePng(files[1]?.bytes ?? new Uint8Array());
    expect([blue.width, blue.height]).toEqual([40, 20]);
    expect([...blue.data.subarray(0, 3)]).toEqual([0, 0, 255]);

    const cyan = await decodePng(files[3]?.bytes ?? new Uint8Array());
    expect([cyan.width, cyan.height]).toEqual([2, 2]);
    const [r = 0, g = 0, b = 0] = cyan.data;
    expect(r).toBeLessThan(80);
    expect(g).toBeGreaterThan(150);
    expect(b).toBeGreaterThan(200);
  });

  it('selects pages and skips small images', async () => {
    const files = await pdf(input).extractImages({ pages: [2], minSize: 10 });
    expect(files.map((f) => f.name)).toEqual(['page-2-image-1.jpg']);
    const noIcons = await pdf(input).extractImages({ minSize: 10 });
    expect(noIcons.map((f) => f.name)).toEqual(['page-1-image-1.jpg', 'page-1-image-2.png']);
  });

  it('runs as a recipe output, after other steps', async () => {
    const recipe = pdf(input).removePages([1]).toRecipe();
    const result = await runRecipe(
      { ...recipe, output: { kind: 'imageFiles', options: { minSize: 10 } } },
      { inputs: { 'input-1': input } },
    );
    if (result.kind !== 'imageFiles') throw new Error('expected images');
    expect(result.files.map((f) => f.name)).toEqual(['page-1-image-1.jpg']);
  });
});
