/**
 * `grayscale` through the public pipeline: each way a PDF can give a color, rendered before and
 * after. The page after must have no color, and the gray that the page before has.
 */
import {
  decodePDFRawStream,
  PDFDocument,
  PDFName,
  type PDFObject,
  PDFRawStream,
} from '@cantoo/pdf-lib';
import {
  fromImages,
  openDocument,
  pdf,
  type PdfBastionWarning,
  use,
  type AnnotationInput,
} from '@pdfbastion/core';
import { encodeImage, encodeJpeg, type RgbaImage } from '@pdfbastion/core/internal/pdf-lib';
import { loadPdf, samplePdf } from '@pdfbastion/test-utils';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { decodePng } from '../../core/src/golden/golden.ts';
import { shutdownWorkerPool } from '../../core/src/runtime/run.ts';
import { annotatePlugin } from '../../annotate/src/index.ts';
import { optimizePlugin } from './index.ts';

beforeAll(() => {
  use(optimizePlugin, annotatePlugin);
});

afterAll(async () => {
  await shutdownWorkerPool();
});

interface Page {
  readonly data: Uint8Array | Uint8ClampedArray;
  readonly width: number;
  readonly height: number;
}

async function render(bytes: Uint8Array): Promise<Page> {
  await using doc = await openDocument(bytes);
  return decodePng((await (await doc.getPage(1)).render({ dpi: 72 })).bytes);
}

/** Share of pixels with a color, and share whose gray is not the one expected. */
function compare(before: Page, after: Page, tolerance: number): { colored: number; wrong: number } {
  expect([after.width, after.height]).toEqual([before.width, before.height]);
  let colored = 0;
  let wrong = 0;
  for (let i = 0; i < before.data.length; i += 4) {
    const [r = 0, g = 0, b = 0] = before.data.subarray(i, i + 3);
    const [x = 0, y = 0, z = 0] = after.data.subarray(i, i + 3);
    if (Math.max(x, y, z) - Math.min(x, y, z) > 1) colored++;
    if (Math.abs(0.3 * r + 0.59 * g + 0.11 * b - x) > tolerance) wrong++;
  }
  const pixels = before.width * before.height;
  return { colored: colored / pixels, wrong: wrong / pixels };
}

/** Colorful pixels of a page: a test of nothing would pass otherwise. */
function colorful(page: Page): number {
  let count = 0;
  for (let i = 0; i < page.data.length; i += 4) {
    const [r = 0, g = 0, b = 0] = page.data.subarray(i, i + 3);
    if (Math.max(r, g, b) - Math.min(r, g, b) > 30) count++;
  }
  return count / (page.width * page.height);
}

async function check(
  input: Uint8Array,
  { tolerance = 6, share = 0.02, minimum = 0.1 } = {},
): Promise<Uint8Array> {
  const warnings: PdfBastionWarning[] = [];
  const out = await pdf(input)
    .grayscale()
    .save({ onWarning: (warning) => warnings.push(warning) });
  expect(warnings).toEqual([]);
  const before = await render(input);
  expect(colorful(before)).toBeGreaterThan(minimum);
  const { colored, wrong } = compare(before, await render(out), tolerance);
  expect(colored).toBe(0);
  expect(wrong).toBeLessThan(share);
  return out;
}

type Build = (doc: PDFDocument) => {
  content: string | Uint8Array;
  resources?: Record<string, unknown>;
};

/** A one-page document of 200 × 200 points. */
async function make(build: Build): Promise<Uint8Array> {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const page = doc.addPage([200, 200]);
  const { content, resources = {} } = build(doc);
  page.node.set(PDFName.of('Resources'), doc.context.obj(resources as never));
  page.node.set(PDFName.of('Contents'), doc.context.register(doc.context.flateStream(content)));
  return doc.save();
}

const name = (value: string): PDFName => PDFName.of(value);

/** Color bars: red, green, blue and yellow. */
function bars(width: number, height: number): RgbaImage {
  const colors = [
    [220, 30, 40],
    [20, 160, 60],
    [30, 60, 200],
    [250, 220, 20],
  ];
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const bar = colors[Math.floor(((i % width) * 4) / width)] ?? [];
    data.set([...bar, 255], i * 4);
  }
  return { data, width, height };
}

const RED_TO_BLUE = {
  FunctionType: 2,
  Domain: [0, 1],
  C0: [1, 0, 0],
  C1: [0, 0.2, 1],
  N: 1,
};

describe('grayscale', { timeout: 30_000 }, () => {
  it('turns the device colors of drawings to gray', async () => {
    await check(
      await make(() => ({
        content:
          '1 0 0 rg 0 0 100 100 re f 0 0.6 0.2 rg 100 0 100 100 re f ' +
          '1 0 0 0 k 0 100 100 100 re f q 0 0.8 0.9 0.1 K 20 w 100 150 m 200 150 l S Q',
      })),
      // CMYK has no exact RGB: the renderer and the formula differ a little.
      { tolerance: 62 },
    );
  });

  it('writes the gray of the PDF specification, and nothing else', async () => {
    const input = await make(() => ({
      content: '0.5 g 1 0 0 rg 0 0 10 10 re f % 1 0 0 rg\n(1 0 0 rg) pop 0 1 1 0 K',
    }));
    const [page] = (await loadPdf(await pdf(input).grayscale().save())).getPages();
    const stream = page?.node.Contents();
    const text = new TextDecoder().decode(
      stream instanceof PDFRawStream ? decodePDFRawStream(stream).decode() : undefined,
    );
    expect(text.trim()).toBe('0.5 g  0.3 g  0 0 10 10 re f % 1 0 0 rg\n(1 0 0 rg) pop  0.3 G');
  });

  it('follows calibrated, ICC, Lab, indexed and spot colors', async () => {
    await check(
      await make((doc) => {
        const { context } = doc;
        const profile = context.register(
          context.stream('not a real profile', { N: 3, Alternate: 'DeviceRGB' }),
        );
        const tint = context.register(
          context.stream('{ dup 0.2 mul exch dup 0.9 mul exch 0 mul 0 }', {
            FunctionType: 4,
            Domain: [0, 1],
            Range: [0, 1, 0, 1, 0, 1, 0, 1],
          }),
        );
        return {
          content:
            '/Icc cs 1 0.2 0.1 sc 0 0 100 100 re f /Idx cs 1 sc 100 0 100 100 re f ' +
            '/Spot cs 0.8 scn 0 100 100 100 re f /Lab cs 60 60 20 sc 100 100 100 100 re f',
          resources: {
            ColorSpace: {
              Icc: [name('ICCBased'), profile],
              Idx: [
                name('Indexed'),
                name('DeviceRGB'),
                1,
                context.stream(Uint8Array.of(0, 0, 0, 0, 90, 220)),
              ].map((value, i) => (i === 3 ? context.register(value as PDFObject) : value)),
              Spot: [name('Separation'), name('Ink'), name('DeviceCMYK'), tint],
              Lab: [name('Lab'), { WhitePoint: [0.95, 1, 1.09], Range: [-100, 100, -100, 100] }],
            },
          },
        };
      }),
      { tolerance: 62 },
    );
  });

  it('turns gradients to gray: axial, radial, stitched, and calculated', async () => {
    await check(
      await make((doc) => {
        const { context } = doc;
        const stitched = {
          FunctionType: 3,
          Domain: [0, 1],
          Functions: [RED_TO_BLUE, { ...RED_TO_BLUE, C0: [0, 1, 0], C1: [1, 1, 0] }],
          Bounds: [0.5],
          Encode: [0, 1, 0, 1],
        };
        const calculated = context.register(
          context.stream('{ 0.5 }', {
            FunctionType: 4,
            Domain: [0, 1, 0, 1],
            Range: [0, 1, 0, 1, 0, 1],
          }),
        );
        const base = { ColorSpace: 'DeviceRGB', Extend: [true, true] };
        return {
          content:
            'q 0 0 100 100 re W n /A sh Q q 100 0 100 100 re W n /R sh Q ' +
            'q 0 100 100 100 re W n /F sh Q /Pattern cs /P scn 100 100 100 100 re f',
          resources: {
            Shading: {
              A: { ...base, ShadingType: 2, Coords: [0, 0, 100, 0], Function: RED_TO_BLUE },
              R: {
                ...base,
                ShadingType: 3,
                Coords: [150, 50, 0, 150, 50, 50],
                Function: stitched,
                Background: [1, 0, 1],
              },
              F: {
                ColorSpace: 'DeviceRGB',
                ShadingType: 1,
                Matrix: [100, 0, 0, 100, 0, 100],
                Function: calculated,
              },
            },
            Pattern: {
              P: {
                PatternType: 2,
                Shading: {
                  ...base,
                  ShadingType: 2,
                  Coords: [100, 100, 200, 200],
                  Function: RED_TO_BLUE,
                },
              },
            },
          },
        };
      }),
      { tolerance: 8 },
    );
  });

  it('turns the corners of a mesh to gray', async () => {
    await check(
      await make((doc) => {
        const { context } = doc;
        const corners: [number, number, number[]][] = [
          [0, 0, [255, 0, 0]],
          [255, 0, [0, 160, 0]],
          [0, 255, [0, 0, 255]],
          [255, 0, [0, 160, 0]],
          [255, 255, [250, 220, 0]],
          [0, 255, [0, 0, 255]],
        ];
        const mesh = context.register(
          context.flateStream(
            Uint8Array.from(corners.flatMap(([x, y, color]) => [0, x, y, ...color])),
            {
              ShadingType: 4,
              ColorSpace: 'DeviceRGB',
              BitsPerCoordinate: 8,
              BitsPerComponent: 8,
              BitsPerFlag: 8,
              Decode: [0, 200, 0, 200, 0, 1, 0, 1, 0, 1],
            },
          ),
        );
        return { content: '/M sh', resources: { Shading: { M: mesh } } };
      }),
      { tolerance: 8 },
    );
  });

  it('turns tiling patterns, forms inside forms and Type 3 fonts to gray', async () => {
    await check(
      await make((doc) => {
        const { context } = doc;
        const tile = (paint: number, content: string): PDFObject =>
          context.register(
            context.flateStream(content, {
              PatternType: 1,
              PaintType: paint,
              TilingType: 1,
              BBox: [0, 0, 10, 10],
              XStep: 10,
              YStep: 10,
              Resources: {},
            }),
          );
        const inner = context.register(
          context.flateStream('0 0 1 rg 0 0 100 50 re f', {
            Type: 'XObject',
            Subtype: 'Form',
            BBox: [0, 0, 100, 100],
          }),
        );
        const outer = context.register(
          context.flateStream('1 0 1 rg 0 50 100 50 re f /Inner Do', {
            Type: 'XObject',
            Subtype: 'Form',
            BBox: [0, 0, 100, 100],
            Resources: { XObject: { Inner: inner } },
          }),
        );
        const glyph = context.register(
          context.flateStream('1000 0 d0 1 0 0 rg 0 0 1000 1000 re f'),
        );
        return {
          content:
            '/Pattern cs /Colored scn 0 0 100 100 re f ' +
            '/Under cs 0 0.5 1 /Plain scn 100 0 100 100 re f ' +
            'q 1 0 0 1 0 100 cm /Outer Do Q BT /T3 80 Tf 110 110 Td (a) Tj ET',
          resources: {
            ColorSpace: { Under: [name('Pattern'), name('DeviceRGB')] },
            Pattern: {
              Colored: tile(1, '1 0.4 0 rg 0 0 10 10 re f 0 0.7 0 rg 0 0 5 5 re f'),
              Plain: tile(2, '0 0 8 8 re f'),
            },
            XObject: { Outer: outer },
            Font: {
              T3: {
                Type: 'Font',
                Subtype: 'Type3',
                FontBBox: [0, 0, 1000, 1000],
                FontMatrix: [0.001, 0, 0, 0.001, 0, 0],
                FirstChar: 97,
                LastChar: 97,
                Widths: [1000],
                Encoding: { Type: 'Encoding', Differences: [97, name('square')] },
                CharProcs: { square: glyph },
                Resources: {},
              },
            },
          },
        };
      }),
      { tolerance: 12, share: 0.03 },
    );
  });

  it('turns JPEG and PNG pictures to one gray channel', async () => {
    const jpeg = await encodeJpeg(bars(400, 300), 92, false);
    const png = await encodeImage(bars(400, 300), 'png', 100);
    for (const [picture, filter] of [
      [jpeg, 'DCTDecode'],
      [png, 'FlateDecode'],
    ] as const) {
      const input = await fromImages([picture]).save();
      const out = await check(input, { tolerance: 8 });
      const streams = (await loadPdf(out)).context
        .enumerateIndirectObjects()
        .map(([, object]) => object)
        .filter((object) => object instanceof PDFRawStream)
        .filter((object) => object.dict.get(name('Subtype')) === name('Image'));
      expect(streams.map((image) => image.dict.get(name('ColorSpace')))).toEqual([
        name('DeviceGray'),
      ]);
      expect(streams.map((image) => image.dict.get(name('Filter')))).toEqual([name(filter)]);
    }
  });

  it('keeps the transparency of a picture', async () => {
    const picture = bars(200, 200);
    for (let i = 3; i < picture.data.length / 2; i += 4) picture.data[i] = 0;
    const input = await fromImages([await encodeImage(picture, 'png', 100)]).save();
    await check(input);
  });

  it('reads indexed, 4-bit, CMYK, color-keyed and inline pictures', async () => {
    await check(
      await make((doc) => {
        const { context } = doc;
        const image = (bytes: Uint8Array, dict: Record<string, unknown>): PDFObject =>
          context.register(
            context.flateStream(bytes, {
              Type: 'XObject',
              Subtype: 'Image',
              Width: 2,
              Height: 1,
              BitsPerComponent: 8,
              ...dict,
            }),
          );
        const draw = (key: string, x: number, y: number): string =>
          `q 100 0 0 50 ${x} ${y} cm /${key} Do Q `;
        return {
          content:
            draw('Indexed', 0, 0) +
            draw('Four', 100, 0) +
            draw('Cmyk', 0, 50) +
            draw('Keyed', 100, 50) +
            'q 200 0 0 50 0 100 cm BI /W 2 /H 1 /BPC 8 /CS /RGB /F /AHx ID ff2000 0040ff> EI Q ' +
            'q 200 0 0 50 0 150 cm BI /W 2 /H 1 /BPC 8 /CS [/I /RGB 1 <ff8000008040>] /F /AHx ID 0001> EI Q',
          resources: {
            XObject: {
              Indexed: image(Uint8Array.of(0b0100_0000), {
                BitsPerComponent: 2,
                ColorSpace: [
                  name('Indexed'),
                  name('DeviceRGB'),
                  1,
                  context.register(context.stream(Uint8Array.of(255, 0, 0, 0, 120, 255))),
                ],
              }),
              Four: image(Uint8Array.of(0xf0, 0x00, 0x8f), {
                BitsPerComponent: 4,
                ColorSpace: 'DeviceRGB',
              }),
              Cmyk: image(Uint8Array.of(0, 255, 255, 0, 200, 0, 0, 0), {
                ColorSpace: 'DeviceCMYK',
              }),
              Keyed: image(Uint8Array.of(255, 0, 0, 0, 0, 255), {
                ColorSpace: 'DeviceRGB',
                Mask: [250, 255, 0, 5, 0, 5],
              }),
            },
          },
        };
      }),
      { tolerance: 62, share: 0.04 },
    );
  });

  it('turns annotations and form fields to gray', async () => {
    const annotations: AnnotationInput[] = [
      {
        type: 'highlight',
        page: 1,
        areas: [{ x: 40, y: 40, width: 400, height: 200 }],
        color: '#ff2020',
      },
    ];
    const input = await pdf(await samplePdf())
      .addAnnotations(annotations)
      .save();
    await check(input, { minimum: 0.05, tolerance: 12 });
  });

  it('leaves a gray document as it is, page for page', async () => {
    const input = await make(() => ({ content: '0.4 g 0 0 100 100 re f 1 G 0 0 m 9 9 l S' }));
    const out = await pdf(input).grayscale().save();
    const { colored, wrong } = compare(await render(input), await render(out), 1);
    expect({ colored, wrong }).toEqual({ colored: 0, wrong: 0 });
  });

  it('warns about a color it cannot read, and keeps it', async () => {
    const input = await make(() => ({ content: '/Missing cs 1 0 0 sc 0 0 100 100 re f' }));
    const warnings: PdfBastionWarning[] = [];
    await pdf(input)
      .grayscale()
      .save({ onWarning: (warning) => warnings.push(warning) });
    expect(warnings.map(({ code }) => code)).toEqual(['COLORS_NOT_CONVERTED']);
  });

  it('works in an incremental save', async () => {
    const input = await make(() => ({ content: '1 0 0 rg 0 0 100 100 re f' }));
    const out = await pdf(input).grayscale().save({ incremental: true });
    expect(out.subarray(0, input.length)).toEqual(input);
    expect(compare(await render(input), await render(out), 2)).toEqual({ colored: 0, wrong: 0 });
  });

  it('is written in a recipe', () => {
    expect(
      pdf(new Uint8Array([1]))
        .grayscale()
        .toRecipe().steps,
    ).toEqual([{ op: 'grayscale', args: {} }]);
  });
});
