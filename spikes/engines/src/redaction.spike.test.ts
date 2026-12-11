/**
 * What `EPDFText_RedactInRect(page, rect, a, b)` does, for step 13 (true redaction): the two
 * boolean arguments are not documented in `@embedpdf/pdfium`, so each combination is measured on
 * a page with text, text inside a form XObject, a filled path and an image under one rectangle.
 */
import {
  concatTransformationMatrix,
  drawObject,
  PDFDict,
  PDFDocument,
  PDFName,
  popGraphicsState,
  pushGraphicsState,
  rgb,
  StandardFonts,
} from '@cantoo/pdf-lib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { latin1 } from './fixtures.ts';
import { pdfiumWasmNode, qpdfWasmPathNode } from './node-assets.ts';
import {
  inkInside,
  loadPdfium,
  openDoc,
  type Pdfium,
  pageText,
  renderPage,
  saveDoc,
  withPage,
} from './pdfium.ts';
import { loadQpdf, type Qpdf } from './qpdf.ts';

const DIRECT = 'DIRECT-SECRET';
const IN_FORM = 'FORM-SECRET';
const KEEP = 'Keep this line';

let m: Pdfium;
let qpdf: Qpdf;
let input: Uint8Array;
const opened: (() => void)[] = [];

function open(bytes: Uint8Array): number {
  const { doc, error, free } = openDoc(m, bytes);
  if (!doc) throw new Error(`open failed: ${error}`);
  opened.push(free);
  return doc;
}

function qdf(bytes: Uint8Array): string {
  const out = qpdf.run(['--qdf', '--object-streams=disable', '/in.pdf', '/qdf.pdf'], {
    '/in.pdf': bytes,
  });
  return latin1(out.read('/qdf.pdf'));
}

/** Object types on page 1 (1 text, 2 path, 3 image, 5 form), form children in brackets. */
function objectTypes(doc: number): string {
  return withPage(m, doc, 0, (page) => {
    const list = (count: number, get: (i: number) => number): string =>
      Array.from({ length: count }, (_, i) => {
        const object = get(i);
        const type = m.FPDFPageObj_GetType(object);
        return type === 5
          ? `5[${list(m.FPDFFormObj_CountObjects(object), (j) => m.FPDFFormObj_GetObject(object, j))}]`
          : String(type);
      }).join(',');
    return list(m.FPDFPage_CountObjects(page), (i) => m.FPDFPage_GetObject(page, i));
  });
}

function redact(doc: number, a: boolean, b: boolean): boolean {
  return withPage(m, doc, 0, (page) => {
    const rect = m.pdfium.wasmExports.malloc(16);
    // FS_RECTF: left, top, right, bottom (user space, y up).
    [60, 680, 400, 570].forEach((v, i) => m.pdfium.setValue(rect + i * 4, v, 'float'));
    try {
      return m.EPDFText_RedactInRect(page, rect, a, b) && m.FPDFPage_GenerateContent(page);
    } finally {
      m.pdfium.wasmExports.free(rect);
    }
  });
}

beforeAll(async () => {
  m = await loadPdfium(await pdfiumWasmNode());
  qpdf = await loadQpdf(qpdfWasmPathNode);
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([595.28, 841.89]);
  page.drawText(DIRECT, { x: 72, y: 650, size: 14, font });
  page.drawText(KEEP, { x: 72, y: 500, size: 14, font });
  page.drawRectangle({ x: 300, y: 640, width: 40, height: 20, color: rgb(0.2, 0.6, 0.2) });
  // Crosses the rectangle's right edge (x 400): only partly covered.
  page.drawRectangle({ x: 380, y: 620, width: 100, height: 10, color: rgb(0.2, 0.2, 0.8) });
  const form = doc.context.register(
    doc.context.stream(`BT /F1 14 Tf 72 600 Td (${IN_FORM}) Tj ET`, {
      Type: 'XObject',
      Subtype: 'Form',
      BBox: [0, 0, 595.28, 841.89],
      Resources: { Font: { F1: font.ref } },
    }),
  );
  const image = doc.context.register(
    doc.context.flateStream(new Uint8Array(12).fill(90), {
      Type: 'XObject',
      Subtype: 'Image',
      Width: 2,
      Height: 2,
      ColorSpace: 'DeviceRGB',
      BitsPerComponent: 8,
    }),
  );
  const resources = page.node.normalizedEntries().Resources;
  resources.set(PDFName.of('XObject'), doc.context.obj({ Fm: form, Im: image }));
  page.pushOperators(
    pushGraphicsState(),
    drawObject('Fm'),
    popGraphicsState(),
    pushGraphicsState(),
    concatTransformationMatrix(40, 0, 0, 20, 300, 590),
    drawObject('Im'),
    popGraphicsState(),
  );
  expect(resources.lookup(PDFName.of('XObject'), PDFDict).has(PDFName.of('Fm'))).toBe(true);
  input = await doc.save({ useObjectStreams: false });
});

afterAll(() => opened.forEach((free) => free()));

describe('EPDFText_RedactInRect arguments', () => {
  it('starts from a page with everything to redact', () => {
    const doc = open(input);
    expect(objectTypes(doc)).toBe('1,1,2,2,5[1],3');
    const text = pageText(m, doc, 0);
    expect(text).toContain(DIRECT);
    expect(text).toContain(IN_FORM);
  });

  for (const [a, b] of [
    [false, false],
    [true, false],
    [false, true],
    [true, true],
  ] as const) {
    it(`records what (${a}, ${b}) removes`, () => {
      const doc = open(input);
      expect(redact(doc, a, b)).toBe(true);
      const out = saveDoc(m, doc);
      const again = open(out);
      const text = pageText(m, again, 0);
      const raw = qdf(out);
      const render = renderPage(m, again, 0);
      // Device space: y down, page height 842. The rect spans y 162..272 from the top.
      const finding = {
        objects: objectTypes(again),
        directText: text.includes(DIRECT),
        formText: text.includes(IN_FORM),
        formTextInFile: raw.includes(IN_FORM),
        keep: text.includes(KEEP),
        inkOutsideShapes: inkInside(render, 62, 164, 290, 270) > 0,
        // The partly covered path, outside the rectangle (x 405..475, y from top 212..221).
        partlyCoveredPathOutside: inkInside(render, 405, 213, 475, 220) > 0,
        imageUnchanged: raw.includes('/Width 2'),
      };
      expect(finding).toMatchSnapshot();
      expect(finding.directText).toBe(false);
      expect(finding.keep).toBe(true);
    });
  }
});
