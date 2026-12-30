/** `removeBlankPages()` and `blankPages()`, on pages as programs and scanners make them. */
import { PDFDocument, PDFName, rgb } from '@cantoo/pdf-lib';
import { pageLabels, samplePdf } from '@pdfbastion/test-utils';
import { afterAll, describe, expect, it } from 'vitest';

import { encodeImage } from './engines/image/codecs.ts';
import { isBlankBitmap } from './engines/pdfium/blank.ts';
import { isPdfBastionError, openDocument, pdf } from './index.ts';
import { shutdownWorkerPool } from './runtime/run.ts';

afterAll(async () => {
  await shutdownWorkerPool();
});

const DPI = 100;
const WIDTH = 827;
const HEIGHT = 1169;

type Paint = (set: (x: number, y: number, w: number, h: number, value: number) => void) => void;

/** An A4 page as a scanner sees it: a paper that is never quite white, nor even. */
function scan(paint: Paint = () => undefined, paper = [246, 243, 236]) {
  const data = new Uint8ClampedArray(WIDTH * HEIGHT * 4);
  let seed = 7;
  for (let i = 0; i < data.length; i += 4) {
    seed = (seed * 1_103_515_245 + 12_345) & 0x7fffffff;
    const noise = (seed >> 16) % 13;
    const shade = Math.round(((i / 4) % WIDTH) / 60);
    data.set([...paper.map((value) => value - noise - shade), 255], i);
  }
  paint((x, y, w, h, value) => {
    for (let row = y; row < y + h; row += 1) {
      for (let at = x; at < x + w; at += 1) {
        data.fill(value, (row * WIDTH + at) * 4, (row * WIDTH + at) * 4 + 3);
      }
    }
  });
  return { data, width: WIDTH, height: HEIGHT };
}

const dust: Paint = (set) => {
  for (let i = 0; i < 25; i += 1) set(60 + i * 27, 100 + ((i * 331) % 950), 3, 2, 60);
};
const shadow: Paint = (set) => {
  set(0, 0, 14, HEIGHT, 40);
  set(0, HEIGHT - 9, WIDTH, 9, 90);
};

describe('isBlankBitmap', () => {
  const blank = (paint?: Paint, paper?: number[]): boolean =>
    isBlankBitmap(scan(paint, paper), DPI);

  it.each<[string, Paint | undefined, number[] | undefined]>([
    ['bare paper', undefined, undefined],
    ['dust', dust, undefined],
    ['the shadow of the edges', shadow, undefined],
    ['old yellow paper', undefined, [225, 210, 170]],
    ['the back of a sheet, seen through it', (set) => set(200, 300, 300, 12, 222), undefined],
  ])('sees nothing: %s', (_, paint, paper) => {
    expect(blank(paint, paper)).toBe(true);
  });

  it.each<[string, Paint | undefined, number[] | undefined]>([
    ['a page number', (set) => set(410, 1100, 6, 11, 40), undefined],
    ['a thin line', (set) => set(100, 500, 300, 1, 120), undefined],
    ['a light pencil stroke', (set) => set(300, 500, 40, 2, 185), undefined],
    [
      'a dotted line',
      (set) => Array.from({ length: 80 }, (_, i) => set(90 + i * 8, 600, 2, 2, 60)),
      undefined,
    ],
    ['a dark band wider than a shadow', (set) => set(0, 0, 80, HEIGHT, 40), undefined],
    ['a colored sheet', undefined, [120, 180, 240]],
    ['a black page', undefined, [30, 30, 30]],
  ])('sees something: %s', (_, paint, paper) => {
    expect(blank(paint, paper)).toBe(false);
  });
});

/** Pages: text, nothing, a scan of nothing, a scan of something, a white box, a link. */
async function mixed(): Promise<Uint8Array<ArrayBuffer>> {
  const doc = await PDFDocument.create();
  doc.addPage([595, 842]).drawText('Text', { x: 50, y: 700, size: 12 });
  doc.addPage([595, 842]);
  for (const paint of [
    (set) => (dust(set), shadow(set)),
    (set) => set(300, 500, 90, 12, 50),
  ] as Paint[]) {
    const image = await doc.embedJpg(await encodeImage(scan(paint), 'jpeg', 80));
    doc.addPage([595, 842]).drawImage(image, { x: 0, y: 0, width: 595, height: 842 });
  }
  doc.addPage([595, 842]).drawRectangle({ x: 9, y: 9, width: 90, height: 90, color: rgb(1, 1, 1) });
  const linked = doc.addPage([595, 842]);
  linked.node.set(
    PDFName.of('Annots'),
    doc.context.obj([
      doc.context.register(
        doc.context.obj({
          Type: 'Annot',
          Subtype: 'Link',
          Rect: [10, 10, 99, 99],
          Border: [0, 0, 0],
        }),
      ),
    ]),
  );
  return doc.save();
}

describe('removeBlankPages', { timeout: 30_000 }, () => {
  it('lists the blank pages, then removes them', async () => {
    const input = await mixed();
    const doc = await openDocument(input);
    expect(await doc.blankPages()).toEqual([2, 3, 5]);
    expect(await doc.blankPages({ pages: '3-last' })).toEqual([3, 5]);
    await doc.close();
    const out = await openDocument(await pdf(input).removeBlankPages().save());
    expect(out.pageCount).toBe(3);
    expect(await out.blankPages()).toEqual([]);
    await out.close();
  });

  it('only looks at the pages asked for', async () => {
    const out = await openDocument(
      await pdf(await mixed())
        .removeBlankPages({ pages: [2, 4] })
        .save(),
    );
    expect(out.pageCount).toBe(5);
    await out.close();
  });

  it('changes nothing when no page is blank', async () => {
    const input = await samplePdf({ pages: 3 });
    expect(await pageLabels(await pdf(input).removeBlankPages().save())).toEqual(
      await pageLabels(input),
    );
  });

  it('sees the pages as the steps before left them', async () => {
    const input = await samplePdf({ pages: 2 });
    const out = pdf(input).insertBlank({ after: 1, count: 2 }).removeBlankPages();
    expect(await pageLabels(await out.save())).toEqual(await pageLabels(input));
    expect(out.toRecipe().steps.at(-1)).toEqual({ op: 'removeBlankPages', args: {} });
  });

  it('refuses to remove every page', async () => {
    const doc = await PDFDocument.create();
    doc.addPage();
    doc.addPage();
    const error: unknown = await pdf(await doc.save())
      .removeBlankPages()
      .save()
      .catch((e: unknown) => e);
    expect(isPdfBastionError(error, 'INVALID_INPUT')).toBe(true);
  });
});
