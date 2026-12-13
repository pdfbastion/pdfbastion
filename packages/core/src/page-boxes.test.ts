/**
 * `crop`, `resize` and `addLink`: what the page shows, checked on rendered pixels, and what is
 * placed on it.
 */
import type { PDFRef } from '@cantoo/pdf-lib';
import {
  degrees,
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  type PDFObject,
  type PDFPage,
  PDFString,
  rgb,
} from '@cantoo/pdf-lib';
import { samplePdf } from '@pdfbastion/test-utils';
import { afterAll, describe, expect, it } from 'vitest';

import { decodePng } from './golden/golden.ts';
import { type CropOptions, openDocument, pdf, type PdfPipeline } from './index.ts';
import { shutdownWorkerPool } from './runtime/run.ts';

afterAll(async () => {
  await shutdownWorkerPool();
});

const n = (value: string): PDFName => PDFName.of(value);

const COLORS = { red: rgb(1, 0, 0), green: rgb(0, 1, 0), blue: rgb(0, 0, 1) } as const;

/**
 * A 200 × 100 page: a red square at the top left, a blue one at the bottom right, as displayed
 * when the page is not rotated.
 */
function squares(doc: PDFDocument): PDFPage {
  const page = doc.addPage([200, 100]);
  page.drawRectangle({ x: 0, y: 80, width: 20, height: 20, color: COLORS.red });
  page.drawRectangle({ x: 180, y: 0, width: 20, height: 20, color: COLORS.blue });
  return page;
}

async function build(change?: (doc: PDFDocument, page: PDFPage) => void): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page = squares(doc);
  change?.(doc, page);
  return doc.save();
}

/** Color names at points (displayed page, 1 px per point) of a page. */
async function colors(
  bytes: Uint8Array,
  points: readonly (readonly [number, number])[],
  page = 1,
): Promise<string[]> {
  const [image] = await pdf(bytes).toImages({ dpi: 72, pages: [page] });
  if (!image) throw new Error('No image');
  const { data, width } = await decodePng(image.bytes);
  return points.map(([x, y]) => {
    const at = (Math.floor(y) * width + Math.floor(x)) * 4;
    const on = [0, 1, 2].map((i) => (data[at + i] ?? 0) > 128);
    const names = { 'true,false,false': 'red', 'false,true,false': 'green' } as const;
    const key = on.join(',');
    if (key === 'true,true,true') return 'white';
    if (key === 'false,false,true') return 'blue';
    return names[key as keyof typeof names] ?? key;
  });
}

async function size(pipeline: PdfPipeline, page = 0): Promise<[number, number]> {
  const info = (await pipeline.info()).pages[page];
  return [info?.width ?? 0, info?.height ?? 0];
}

async function annotations(bytes: Uint8Array, page = 0): Promise<PDFDict[]> {
  const doc = await PDFDocument.load(bytes);
  const annots = doc.getPage(page).node.Annots();
  return (annots?.asArray() ?? []).map((ref) => doc.context.lookup(ref, PDFDict));
}

const list = (value: PDFObject | undefined): (number | string)[] =>
  (value as PDFArray)
    .asArray()
    .map((v) => Number(v.toString()))
    .map((v, i) => (Number.isNaN(v) ? ((value as PDFArray).get(i)?.toString() ?? '') : v));

// ─── crop ────────────────────────────────────────────────────────────────────────────────────

describe('crop', () => {
  it('keeps an area', async () => {
    const out = await pdf(await build())
      .crop({ area: { x: 10, y: 10, width: 180, height: 80 } })
      .save();
    expect(await size(pdf(out))).toEqual([180, 80]);
    expect(
      await colors(out, [
        [5, 5],
        [15, 5],
        [175, 75],
        [165, 75],
      ]),
    ).toEqual(['red', 'white', 'blue', 'white']);
  });

  it('cuts margins, one by one or together', async () => {
    const file = await build();
    expect(await size(pdf(file).crop({ margins: 10 }))).toEqual([180, 80]);
    const out = await pdf(file)
      .crop({ margins: { top: 15, left: 5 } })
      .save();
    expect(await size(pdf(out))).toEqual([195, 85]);
    expect(
      await colors(out, [
        [2, 2],
        [17, 2],
        [2, 7],
      ]),
    ).toEqual(['red', 'white', 'white']);
  });

  it.each([90, 180, 270])('uses the page as displayed, rotated by %i', async (angle) => {
    const file = await build((_doc, page) => page.setRotation(degrees(angle)));
    const [width, height] = await size(pdf(file));
    const corners: Record<number, [number, number]> = {
      90: [width - 20, 0],
      180: [width - 20, height - 20],
      270: [0, height - 20],
    };
    const [x, y] = corners[angle] ?? [0, 0];
    const out = await pdf(file)
      .crop({ area: { x, y, width: 20, height: 20 } })
      .save();
    expect(await size(pdf(out))).toEqual([20, 20]);
    expect(
      await colors(out, [
        [1, 1],
        [18, 18],
      ]),
    ).toEqual(['red', 'red']);
  });

  it('crops a page again, from what it shows', async () => {
    const out = await pdf(await build())
      .crop({ margins: 10 })
      .crop({ area: { x: 0, y: 0, width: 10, height: 10 } })
      .save();
    expect(await size(pdf(out))).toEqual([10, 10]);
    expect(await colors(out, [[5, 5]])).toEqual(['red']);
  });

  it('ignores the part outside the page, and refuses an area outside it', async () => {
    const file = await build();
    const beyond = { x: 150, y: -10, width: 500, height: 60 };
    expect(await size(pdf(file).crop({ area: beyond }))).toEqual([50, 50]);
    for (const options of [
      { area: { x: 300, y: 0, width: 10, height: 10 } },
      { margins: { left: 120, right: 80 } },
    ] satisfies CropOptions[]) {
      await expect(pdf(file).crop(options).save()).rejects.toMatchObject({
        code: 'INVALID_ARGUMENT',
        details: { page: 1 },
      });
    }
  });

  it('only changes the chosen pages', async () => {
    const out = pdf(await samplePdf({ pages: 2 })).crop({ pages: [2], margins: 10 });
    const [first, second] = [await size(out, 0), await size(out, 1)];
    expect([first[0] - second[0], first[1] - second[1]]).toEqual([20, 20]);
  });

  it('refuses an area with margins, or neither', async () => {
    const file = await build();
    for (const options of [{}, { margins: 1, area: { x: 0, y: 0, width: 9, height: 9 } }]) {
      await expect(
        pdf(file)
          .crop(options as CropOptions)
          .save(),
      ).rejects.toMatchObject({ code: 'INVALID_ARGUMENT' });
    }
  });
});

// ─── resize ──────────────────────────────────────────────────────────────────────────────────

describe('resize', () => {
  it('scales the content and centers it', async () => {
    const out = await pdf(await build())
      .resize({ size: { width: 400, height: 400 } })
      .save();
    expect(await size(pdf(out))).toEqual([400, 400]);
    // Twice as large, with 100 points above and below.
    expect(
      await colors(out, [
        [2, 98],
        [2, 102],
        [38, 138],
        [42, 138],
        [398, 298],
        [398, 302],
      ]),
    ).toEqual(['white', 'red', 'red', 'white', 'blue', 'white']);
  });

  it('turns named sizes like the page', async () => {
    const landscape = await build();
    const [w, h] = await size(pdf(landscape).resize({ size: 'A4' }));
    expect([w, h].map(Math.round)).toEqual([842, 595]);
    const [pw, ph] = await size(pdf(landscape).rotate({ degrees: 90 }).resize({ size: 'A4' }));
    expect([pw, ph].map(Math.round)).toEqual([595, 842]);
  });

  it.each([90, 180, 270])('follows a page rotated by %i', async (angle) => {
    const file = await build((_doc, page) => page.setRotation(degrees(angle)));
    const [width, height] = await size(pdf(file));
    const out = await pdf(file)
      .resize({ size: { width: width * 2, height: height * 2 } })
      .save();
    expect(await size(pdf(out))).toEqual([width * 2, height * 2]);
    const at = {
      90: [width * 2 - 2, 2],
      180: [width * 2 - 2, height * 2 - 2],
      270: [2, height * 2 - 2],
    };
    const [x = 0, y = 0] = at[angle as 90 | 180 | 270];
    expect(await colors(out, [[x, y]])).toEqual(['red']);
  });

  it('keeps the size of the content on request', async () => {
    const out = await pdf(await build())
      .resize({ size: { width: 300, height: 60 }, scale: 'none' })
      .save();
    // Centered: 50 points more on each side, 20 less above and below.
    expect(
      await colors(out, [
        [60, 2],
        [60, 30],
        [239, 58],
      ]),
    ).toEqual(['white', 'white', 'white']);
    const wide = await pdf(await build())
      .resize({ size: { width: 300, height: 100 }, scale: 'none' })
      .save();
    expect(
      await colors(wide, [
        [48, 5],
        [52, 5],
        [72, 5],
      ]),
    ).toEqual(['white', 'red', 'white']);
  });

  it('does not show what a crop had hidden', async () => {
    const out = await pdf(await build())
      .crop({ area: { x: 30, y: 0, width: 100, height: 100 } })
      .resize({ size: { width: 300, height: 100 } })
      .save();
    expect(
      await colors(out, [
        [75, 5],
        [85, 5],
      ]),
    ).toEqual(['white', 'white']);
  });

  it('moves gradients and tiles with the content', async () => {
    const file = await build((doc, page) => {
      const { context } = doc;
      // Red on the left half of the square at (100, 40), green on the right half.
      const gradient = context.register(
        context.obj({
          PatternType: 2,
          Shading: {
            ShadingType: 2,
            ColorSpace: 'DeviceRGB',
            Coords: [109.9, 0, 110.1, 0],
            Extend: [true, true],
            Function: { FunctionType: 2, Domain: [0, 1], C0: [1, 0, 0], C1: [0, 1, 0], N: 1 },
          },
        }),
      );
      const tile = context.register(
        context.flateStream('0 0 1 rg 0 0 10 20 re f', {
          PatternType: 1,
          PaintType: 1,
          TilingType: 1,
          BBox: [0, 0, 20, 20],
          XStep: 20,
          YStep: 20,
          Resources: {},
        }),
      );
      const resources = page.node.normalizedEntries().Resources;
      resources.set(n('Pattern'), context.obj({ G: gradient, T: tile }));
      const draw = '/Pattern cs /G scn 100 40 20 20 re f /T scn 60 40 20 20 re f';
      const contents = page.node.normalizedEntries().Contents as PDFArray;
      contents.push(context.register(context.flateStream(draw)));
    });
    const out = await pdf(file)
      .resize({ size: { width: 400, height: 300 } })
      .save();
    // Twice as large, 50 points lower.
    const y = 150;
    expect(
      await colors(out, [
        [205, y],
        [216, y],
        [224, y],
        [235, y],
        [125, y],
        [136, y],
        [144, y],
        [155, y],
      ]),
    ).toEqual(['red', 'red', 'green', 'green', 'blue', 'blue', 'white', 'white']);
  });

  it('moves annotations, and destinations in links and bookmarks', async () => {
    const file = await build((doc, page) => {
      const { context } = doc;
      const add = (dict: PDFDict): PDFRef => context.register(dict);
      const dest = context.obj([page.ref, 'XYZ', 10, 90, 2]);
      const bookmark = context.nextRef();
      const outlines = context.register(
        context.obj({ Type: 'Outlines', First: bookmark, Last: bookmark, Count: 1 }),
      );
      context.assign(
        bookmark,
        context.obj({ Title: PDFString.of('Here'), Parent: outlines, Dest: dest }),
      );
      doc.catalog.set(n('Outlines'), outlines);
      page.node.set(
        n('Annots'),
        context.obj([
          add(
            context.obj({
              Type: 'Annot',
              Subtype: 'Highlight',
              Rect: [10, 10, 50, 20],
              QuadPoints: [10, 20, 50, 20, 10, 10, 50, 10],
            }),
          ),
          add(
            context.obj({
              Type: 'Annot',
              Subtype: 'Ink',
              Rect: [0, 0, 10, 10],
              InkList: [[1, 2, 3, 4]],
            }),
          ),
          add(
            context.obj({
              Type: 'Annot',
              Subtype: 'Link',
              Rect: [0, 0, 10, 10],
              A: { S: 'GoTo', D: [page.ref, 'FitR', 0, 0, 100, 50] },
            }),
          ),
        ]),
      );
    });
    const out = await pdf(file)
      .resize({ size: { width: 400, height: 300 } })
      .save();
    const [highlight, ink, link] = await annotations(out);
    expect(list(highlight?.get(n('Rect')))).toEqual([20, 70, 100, 90]);
    expect(list(highlight?.get(n('QuadPoints')))).toEqual([20, 90, 100, 90, 20, 70, 100, 70]);
    expect(list((ink?.get(n('InkList')) as PDFArray).get(0))).toEqual([2, 54, 6, 58]);
    const target = (link?.lookup(n('A')) as PDFDict).lookup(n('D'));
    expect(list(target).slice(1)).toEqual(['/FitR', 0, 50, 200, 150]);
    const doc = await PDFDocument.load(out);
    const outlines = doc.catalog.lookup(n('Outlines'), PDFDict);
    const bookmark = outlines.lookup(n('First'), PDFDict).lookup(n('Dest'));
    expect(list(bookmark).slice(1)).toEqual(['/XYZ', 20, 230, 2]);
  });

  it('keeps form fields usable', async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([200, 100]);
    const field = doc.getForm().createTextField('name');
    field.addToPage(page, { x: 20, y: 40, width: 100, height: 20 });
    field.setFontSize(10);
    field.setText('Ada');
    const out = await pdf(await doc.save())
      .resize({ size: { width: 400, height: 200 } })
      .save();
    const opened = await openDocument(out);
    const [read] = await opened.form.fields();
    await opened.close();
    expect(read).toMatchObject({ name: 'name', value: 'Ada' });
    expect(read?.rect?.x).toBeCloseTo(39, 0);
    expect(read?.rect?.width).toBeCloseTo(202, -1);
    const [widget] = await annotations(out);
    expect(widget?.get(n('DA'))?.toString()).toContain(' 20 Tf');
  });

  it('leaves the copy of a page alone', async () => {
    const out = await pdf(await build())
      .addText({ text: 'x', at: { x: 100, y: 50 } })
      .duplicate({ pages: [1] })
      .resize({ pages: [1], size: { width: 400, height: 200 } })
      .save();
    expect(await size(pdf(out), 1)).toEqual([200, 100]);
    expect(
      await colors(
        out,
        [
          [15, 15],
          [25, 15],
        ],
        2,
      ),
    ).toEqual(['red', 'white']);
  });

  it('keeps the text', async () => {
    const file = await samplePdf({ pages: 2 });
    const before = await pdf(file).toText();
    expect(await pdf(file).resize({ size: 'A5' }).toText()).toBe(before);
  });
});

// ─── addLink ─────────────────────────────────────────────────────────────────────────────────

describe('addLink', () => {
  const area = { x: 10, y: 20, width: 50, height: 10 };

  it('links to a web address', async () => {
    const out = await pdf(await build())
      .addLink({ page: 1, area, to: { url: 'https://example.com/a_(b)?q=é' } })
      .save();
    const [link] = await annotations(out);
    expect(link?.get(n('Subtype'))).toBe(n('Link'));
    expect(list(link?.get(n('Rect')))).toEqual([10, 70, 60, 80]);
    const uri = (link?.lookup(n('A')) as PDFDict).lookup(n('URI'), PDFString);
    expect(uri.decodeText()).toBe('https://example.com/a_(b)?q=%C3%A9');
    const doc = await openDocument(out);
    expect(await doc.annotations.list()).toMatchObject([{ type: 'link', page: 1, rect: area }]);
    await doc.close();
  });

  it('links to a page, which the link follows', async () => {
    const out = await pdf(await samplePdf({ pages: 3 }))
      .addLink({ page: 1, area, to: { page: -1 } })
      .removePages([2])
      .save();
    const doc = await PDFDocument.load(out);
    const [link] = await annotations(out);
    const dest = link?.lookup(n('Dest'), PDFArray);
    expect(dest?.get(0)).toBe(doc.getPage(1).ref);
    expect(await annotations(await pdf(out).removePages([2]).save())).toEqual([]);
  });

  it('places the area on the page as displayed', async () => {
    const file = await build((_doc, page) => page.setRotation(degrees(90)));
    const out = await pdf(file)
      .addLink({ page: 1, area, to: { page: 1 } })
      .save();
    const doc = await openDocument(out);
    expect(await doc.annotations.list()).toMatchObject([{ rect: area }]);
    await doc.close();
  });

  it('refuses scripts, files, relative addresses and missing pages', async () => {
    const file = await build();
    for (const url of ['javascript:alert(1)', 'file:///etc/passwd', '/page', 'example.com']) {
      await expect(pdf(file).addLink({ page: 1, area, to: { url } }).save()).rejects.toMatchObject({
        code: 'INVALID_ARGUMENT',
      });
    }
    for (const options of [
      { page: 2, area, to: { page: 1 } },
      { page: 1, area, to: { page: 2 } },
    ]) {
      await expect(pdf(file).addLink(options).save()).rejects.toMatchObject({
        code: 'PAGE_OUT_OF_RANGE',
      });
    }
  });

  it('adds nothing to the copy of a page', async () => {
    const out = await pdf(await build())
      .addLink({ page: 1, area, to: { page: 1 } })
      .duplicate({ pages: [1] })
      .addLink({ page: 1, area, to: { page: 1 } })
      .save();
    expect([await annotations(out, 0), await annotations(out, 1)].map((a) => a.length)).toEqual([
      2, 1,
    ]);
  });
});
