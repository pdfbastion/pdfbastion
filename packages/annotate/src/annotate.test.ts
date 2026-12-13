/**
 * The annotate plugin through the public pipeline: addAnnotations, removeAnnotations and
 * flattenAnnotations, checked on the saved structure and on rendered pixels.
 */
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFRef,
  PDFString,
} from '@cantoo/pdf-lib';
import {
  type AnnotationInput,
  isPdfBastionError,
  pdf,
  type PdfBastionError,
  type PdfBastionWarning,
  use,
} from '@pdfbastion/core';
import { corpusUrl, loadPdf, pageContent, samplePdf, testFont } from '@pdfbastion/test-utils';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// Test helper shared with core's render tests (decodes PNG with the library's own codec).
import { decodePng, type Pixels } from '../../core/src/golden/golden.ts';
import { shutdownWorkerPool } from '../../core/src/runtime/run.ts';
import { annotatePlugin } from './index.ts';

// This package has no Node typings: the Node API used here is typed by hand.
const fsModule = 'node:fs/promises';
const fs = (await import(fsModule)) as { readFile: (url: URL) => Promise<Uint8Array> };

beforeAll(() => {
  use(annotatePlugin);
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

/** The page's annotation dictionaries, in order. 1-based page. */
async function annots(bytes: Uint8Array, page = 1): Promise<PDFDict[]> {
  const doc = await loadPdf(bytes);
  const array = doc.getPage(page - 1).node.Annots();
  return (array?.asArray() ?? []).map((entry) => doc.context.lookup(entry, PDFDict));
}

/** Ids as `removeAnnotations({ ids })` takes them. */
async function ids(bytes: Uint8Array, page = 1): Promise<string[]> {
  const doc = await loadPdf(bytes);
  return (
    doc
      .getPage(page - 1)
      .node.Annots()
      ?.asArray() ?? []
  ).map((entry) =>
    entry instanceof PDFRef ? `${entry.objectNumber}-${entry.generationNumber}` : 'inline',
  );
}

const subtype = (dict: PDFDict): string | undefined =>
  dict.lookupMaybe(PDFName.of('Subtype'), PDFName)?.decodeText();

const numbers = (dict: PDFDict, key: string): number[] =>
  dict
    .lookup(PDFName.of(key), PDFArray)
    .asArray()
    .map((item) => (item as PDFNumber).asNumber());

const rgbAt = (pixels: Pixels, x: number, y: number): number[] => {
  const i = (y * pixels.width + x) * 4;
  return [pixels.data[i] ?? -1, pixels.data[i + 1] ?? -1, pixels.data[i + 2] ?? -1];
};
const isYellow = ([r = 0, g = 0, b = 255]: number[]): boolean => r > 200 && g > 200 && b < 80;
const isWhite = (rgb: number[]): boolean => rgb.every((channel) => channel > 240);

async function render(bytes: Uint8Array, dpi = 36): Promise<Pixels[]> {
  const images = await pdf(bytes).toImages({ dpi });
  return Promise.all(images.map((image) => decodePng(image.bytes)));
}

const square = (): Promise<Uint8Array<ArrayBuffer>> => samplePdf({ pages: 1, size: [200, 200] });

describe('addAnnotations', () => {
  it('adds every annotation type, each with its own appearance', async () => {
    const image = (await pdf(await square()).toImages({ dpi: 10 }))[0]?.bytes ?? new Uint8Array();
    const all: AnnotationInput[] = [
      { type: 'highlight', page: 1, areas: [{ x: 10, y: 10, width: 50, height: 10 }] },
      { type: 'underline', page: 1, areas: [{ x: 10, y: 30, width: 50, height: 10 }] },
      { type: 'strikeout', page: 1, areas: [{ x: 10, y: 50, width: 50, height: 10 }] },
      { type: 'note', page: 1, at: { x: 100, y: 10 }, text: 'A note' },
      { type: 'freeText', page: 1, area: { x: 10, y: 70, width: 80, height: 30 }, text: 'Free' },
      {
        type: 'ink',
        page: 1,
        paths: [
          [
            { x: 10, y: 120 },
            { x: 50, y: 140 },
          ],
        ],
      },
      { type: 'stamp', page: 1, area: { x: 100, y: 100, width: 50, height: 50 }, image },
    ];
    const out = await pdf(await square())
      .addAnnotations(all)
      .save();
    const dicts = await annots(out);
    expect(dicts.map(subtype)).toEqual([
      'Highlight',
      'Underline',
      'StrikeOut',
      'Text',
      'FreeText',
      'Ink',
      'Stamp',
    ]);
    for (const dict of dicts) {
      expect(dict.lookup(PDFName.of('AP'), PDFDict).get(PDFName.of('N'))).toBeInstanceOf(PDFRef);
      // Printed like the page.
      expect(dict.lookup(PDFName.of('F'), PDFNumber).asNumber()).toBe(4);
    }
  });

  it('writes the quad points top-left, top-right, bottom-left, bottom-right', async () => {
    const out = await pdf(await square())
      .addAnnotations([
        {
          type: 'highlight',
          page: 1,
          areas: [{ x: 10, y: 20, width: 100, height: 10 }],
        },
      ])
      .save();
    const [highlight] = await annots(out);
    if (!highlight) throw new Error('No annotation');
    expect(numbers(highlight, 'QuadPoints')).toEqual([10, 180, 110, 180, 10, 170, 110, 170]);
    expect(numbers(highlight, 'Rect')).toEqual([10, 170, 110, 180]);
  });

  it('stores texts in any script', async () => {
    const out = await pdf(await square())
      .addAnnotations([{ type: 'note', page: 1, at: { x: 0, y: 0 }, text: 'Ωmega ✓ 日本' }])
      .save();
    const [note] = await annots(out);
    const contents = note?.lookup(PDFName.of('Contents'));
    expect(contents).toBeInstanceOf(PDFHexString);
    expect((contents as PDFHexString).decodeText()).toBe('Ωmega ✓ 日本');
  });

  it('draws in the displayed frame of rotated pages', async () => {
    const rotated = await fs.readFile(corpusUrl('rotated.pdf'));
    const out = await pdf(rotated)
      .addAnnotations([
        ...[1, 2, 3, 4].map((page): AnnotationInput => ({
          type: 'highlight',
          page,
          areas: [{ x: 0, y: 0, width: 60, height: 40 }],
        })),
      ])
      .save();
    for (const page of await render(out)) {
      // 60 × 40 points = 30 × 20 pixels at 36 dpi, in the displayed top-left corner.
      expect(isYellow(rgbAt(page, 2, 2))).toBe(true);
      expect(isYellow(rgbAt(page, 27, 17))).toBe(true);
      expect(isWhite(rgbAt(page, 33, 2))).toBe(true);
      expect(isWhite(rgbAt(page, 2, 23))).toBe(true);
    }
  });

  it('names a character the free text font cannot write, and takes font files', async () => {
    const area = { x: 0, y: 0, width: 100, height: 40 };
    const error = await rejection(
      pdf(await square())
        .addAnnotations([{ type: 'freeText', page: 1, area, text: 'Ωmega' }])
        .save(),
    );
    expect(error.code).toBe('INVALID_ARGUMENT');
    expect(error.message).toContain('U+03A9');
    const out = await pdf(await square())
      .addAnnotations([
        {
          type: 'freeText',
          page: 1,
          area,
          text: 'ΩA',
          font: { file: testFont('ΩA') },
        },
      ])
      .save();
    expect((await annots(out)).map(subtype)).toEqual(['FreeText']);
  });

  it('refuses a page that does not exist', async () => {
    const error = await rejection(
      pdf(await square())
        .addAnnotations([{ type: 'note', page: 3, at: { x: 0, y: 0 }, text: 'x' }])
        .save(),
    );
    expect(error.code).toBe('PAGE_OUT_OF_RANGE');
  });
});

describe('removeAnnotations', () => {
  const marked = async (): Promise<Uint8Array> =>
    pdf(await samplePdf({ pages: 2 }))
      .addAnnotations([
        { type: 'highlight', page: 1, areas: [{ x: 10, y: 10, width: 50, height: 10 }] },
        { type: 'note', page: 1, at: { x: 100, y: 10 }, text: 'A' },
        { type: 'note', page: 2, at: { x: 100, y: 10 }, text: 'B' },
      ])
      .save();

  it('removes every annotation by default', async () => {
    const out = await pdf(await marked())
      .removeAnnotations()
      .save();
    expect(await annots(out, 1)).toEqual([]);
    expect(await annots(out, 2)).toEqual([]);
  });

  it('filters by page, type and id', async () => {
    const input = await marked();
    const byType = await pdf(input)
      .removeAnnotations({ types: ['note'], pages: '1' })
      .save();
    expect((await annots(byType, 1)).map(subtype)).toEqual(['Highlight']);
    expect((await annots(byType, 2)).map(subtype)).toEqual(['Text']);
    const [first] = await ids(input, 1);
    const byId = await pdf(input)
      .removeAnnotations({ ids: [first ?? ''] })
      .save();
    expect((await annots(byId, 1)).map(subtype)).toEqual(['Text']);
  });

  it('warns about ids it did not find', async () => {
    const warnings: PdfBastionWarning[] = [];
    await pdf(await marked())
      .removeAnnotations({ ids: ['9999-0'] })
      .save({ onWarning: (warning) => warnings.push(warning) });
    expect(warnings.map((warning) => warning.code)).toEqual(['ANNOTATION_NOT_FOUND']);
  });

  it('keeps form fields, and refuses to remove them', async () => {
    const form = await fs.readFile(corpusUrl('form-fields.pdf'));
    const before = (await annots(form)).length;
    const out = await pdf(form)
      .addAnnotations([{ type: 'note', page: 1, at: { x: 0, y: 0 }, text: 'x' }])
      .removeAnnotations()
      .save();
    expect((await annots(out)).length).toBe(before);
    expect((await loadPdf(out)).getForm().getFields().length).toBe(7);
    const error = await rejection(
      pdf(form)
        .removeAnnotations({ types: ['widget'] })
        .save(),
    );
    expect(error.code).toBe('INVALID_ARGUMENT');
  });

  it('removes the popup with its annotation', async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([200, 200]);
    const popup = doc.context.register(
      doc.context.obj({ Type: 'Annot', Subtype: 'Popup', Rect: [100, 100, 180, 150] }),
    );
    const note = doc.context.register(
      doc.context.obj({
        Type: 'Annot',
        Subtype: 'Text',
        Rect: [10, 10, 30, 30],
        Contents: PDFString.of('x'),
        Popup: popup,
      }),
    );
    page.node.set(PDFName.of('Annots'), doc.context.obj([note, popup]));
    const out = await pdf(await doc.save())
      .removeAnnotations({ types: ['note'] })
      .save();
    expect(await annots(out)).toEqual([]);
  });
});

describe('flattenAnnotations', () => {
  it('draws the annotations into the page and removes them', async () => {
    const rotated = await fs.readFile(corpusUrl('rotated.pdf'));
    const annotated = await pdf(rotated)
      .addAnnotations([
        ...[1, 2, 3, 4].map((page): AnnotationInput => ({
          type: 'highlight',
          page,
          areas: [{ x: 0, y: 0, width: 60, height: 40 }],
        })),
      ])
      .save();
    const out = await pdf(annotated).flattenAnnotations().save();
    for (const page of [1, 2, 3, 4]) expect(await annots(out, page)).toEqual([]);
    expect(await pageContent(out, 1)).toMatch(/ Do\b/);
    for (const page of await render(out)) {
      expect(isYellow(rgbAt(page, 2, 2))).toBe(true);
      expect(isYellow(rgbAt(page, 27, 17))).toBe(true);
      expect(isWhite(rgbAt(page, 33, 2))).toBe(true);
    }
  });

  it('only flattens the selected pages', async () => {
    const out = await pdf(await samplePdf({ pages: 2 }))
      .addAnnotations([
        { type: 'note', page: 1, at: { x: 0, y: 0 }, text: 'A' },
        { type: 'note', page: 2, at: { x: 0, y: 0 }, text: 'B' },
      ])
      .flattenAnnotations({ pages: '2' })
      .save();
    expect((await annots(out, 1)).map(subtype)).toEqual(['Text']);
    expect(await annots(out, 2)).toEqual([]);
  });

  it('leaves form fields and links, drops hidden annotations, keeps those it cannot draw', async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([200, 200]);
    const add = (entries: Record<string, unknown>): void => {
      const ref = doc.context.register(
        doc.context.obj({ Type: 'Annot', Rect: [10, 10, 50, 50], ...entries } as never),
      );
      const annotsArray = page.node.Annots() ?? doc.context.obj([]);
      annotsArray.push(ref);
      page.node.set(PDFName.of('Annots'), annotsArray);
    };
    add({ Subtype: 'Link' });
    add({ Subtype: 'Square', F: 2 }); // Hidden
    add({ Subtype: 'Square' }); // No appearance
    const form = doc.getForm();
    form.createTextField('name').addToPage(page, { x: 100, y: 100, width: 80, height: 20 });
    const warnings: PdfBastionWarning[] = [];
    const out = await pdf(await doc.save())
      .flattenAnnotations()
      .save({ onWarning: (warning) => warnings.push(warning) });
    expect((await annots(out)).map(subtype)).toEqual(['Link', 'Square', 'Widget']);
    expect(warnings.map((warning) => [warning.code, warning.page])).toEqual([
      ['ANNOTATION_NOT_FLATTENED', 1],
    ]);
  });
});
