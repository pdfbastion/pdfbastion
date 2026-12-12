/**
 * `redact` through the public pipeline (spec §9): the redacted strings are gone from the
 * extracted text, the decoded streams, annotations, form values, metadata, XMP and bookmarks;
 * text outside the boxes stays.
 */
import {
  decodePDFRawStream,
  degrees,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFRawStream,
  StandardFonts,
} from '@cantoo/pdf-lib';
import {
  isPdfBastionError,
  openDocument,
  pdf,
  type PdfBastionWarning,
  use,
} from '@pdfbastion/core';
import { corpusUrl, PERSONAL_DATA, REDACTION } from '@pdfbastion/test-utils';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { decodePng } from '../../core/src/golden/golden.ts';
import { shutdownWorkerPool } from '../../core/src/runtime/run.ts';
import { securePlugin } from './index.ts';

// Node only: a variable keeps the browser type check from resolving the module.
const fsModule = 'node:fs/promises';
const { readFile } = (await import(fsModule)) as {
  readFile: (url: URL) => Promise<Uint8Array>;
};

beforeAll(() => {
  use(securePlugin);
});

afterAll(async () => {
  await shutdownWorkerPool();
});

const input = (): Promise<Uint8Array> => readFile(corpusUrl('redaction.pdf'));

/** UTF-16BE hex, as pdf-lib writes text strings, and plain hex. */
const hexForms = (text: string): string[] => [
  [...text].map((c) => c.charCodeAt(0).toString(16).padStart(2, '0')).join(''),
  [...text].map((c) => c.charCodeAt(0).toString(16).padStart(4, '0')).join(''),
];

/** Every stream of the file, decoded, and every other object, as lowercase text. */
async function everything(bytes: Uint8Array): Promise<string> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  const parts: string[] = [];
  for (const [, object] of doc.context.enumerateIndirectObjects()) {
    if (object instanceof PDFRawStream) {
      parts.push(String.fromCharCode(...decodePDFRawStream(object).decode()));
      parts.push(object.dict.toString());
    } else {
      parts.push(object.toString());
    }
  }
  parts.push(doc.context.trailerInfo.Info?.toString() ?? '');
  return parts.join('\n').toLowerCase();
}

/** Curve operators in the content streams (images left out): the signature is the only curve. */
async function curves(bytes: Uint8Array): Promise<number> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  let count = 0;
  for (const [, object] of doc.context.enumerateIndirectObjects()) {
    if (
      !(object instanceof PDFRawStream) ||
      object.dict.get(PDFName.of('Subtype')) === PDFName.of('Image')
    ) {
      continue;
    }
    const content = String.fromCharCode(...decodePDFRawStream(object).decode());
    count += content.match(/\s[cvy]\s/g)?.length ?? 0;
  }
  return count;
}

function expectGone(all: string, text: string): void {
  expect(all, text).not.toContain(text.toLowerCase());
  for (const hex of hexForms(text)) expect(all, `${text} as hex`).not.toContain(hex);
}

describe('redact', () => {
  it('starts from a file holding the secrets everywhere', async () => {
    const bytes = await input();
    const all = await everything(bytes);
    const text = await pdf(bytes).toText();
    expect(text).toContain(REDACTION.secret);
    expect(text).toContain(REDACTION.email);
    const forms = hexForms(REDACTION.secret);
    expect(
      all.includes(REDACTION.secret.toLowerCase()) || forms.some((hex) => all.includes(hex)),
    ).toBe(true);
  });

  it('removes matched text from pages, forms, annotations, fields, metadata, XMP and bookmarks', async () => {
    const warnings: PdfBastionWarning[] = [];
    const out = await pdf(await input())
      .redact({ text: [REDACTION.secret], patterns: [/[\w.]+@example\.com/] })
      .save({ onWarning: (warning) => warnings.push(warning) });
    const all = await everything(out);
    expectGone(all, REDACTION.secret);
    expectGone(all, REDACTION.email);

    const text = await pdf(out).toText();
    expect(text).not.toContain(REDACTION.secret);
    expect(text).not.toContain(REDACTION.email);
    expect(text).toContain(REDACTION.keep);
    expect(text).toContain('for the file');
    expect(text).toContain('Rotated');

    const doc = await PDFDocument.load(out, { updateMetadata: false });
    const form = doc.getForm();
    expect(
      form
        .getFields()
        .map((field) => field.getName())
        .sort(),
    ).toEqual(['city', 'other']);
    const info = await pdf(out).info();
    expect(info.metadata.title).toBe('Report ');
    expect(info.metadata.author).toBe('Records office');
    await using opened = await openDocument(out);
    const outline = await opened.bookmarks();
    expect(outline.map((b) => b.title)).toEqual(['Section ', 'Annex']);

    const codes = warnings.map((w) => w.code);
    expect(codes).toContain('TEXT_IN_IMAGES');
    expect(codes).toContain('REDACTED_OUTSIDE_PAGES');
  });

  it('redacts an area: image pixels, the drawn signature and the field in it', async () => {
    const bytes = await input();
    const before = await pdf(bytes).extractImages();
    const out = await pdf(bytes)
      .redact({ areas: [{ page: 1, rect: REDACTION.area }], fill: '#ff0000' })
      .save();
    expect(await curves(bytes)).toBeGreaterThan(0);
    expect(await curves(out)).toBe(0);
    const doc = await PDFDocument.load(out, { updateMetadata: false });
    expect(
      doc
        .getForm()
        .getFields()
        .map((field) => field.getName())
        .sort(),
    ).toEqual(['id', 'other']);
    // The square annotation and the city widget in the area are gone.
    const annots = doc.getPage(0).node.Annots();
    const subtypes = (annots?.asArray() ?? []).map((ref) =>
      String(doc.context.lookup(ref, PDFDict).get(PDFName.of('Subtype'))),
    );
    expect(subtypes.sort()).toEqual(['/Link', '/Text', '/Widget', '/Widget']);
    // The image is still there, with new pixels.
    const after = await pdf(out).extractImages();
    expect(after.length).toBe(before.length);
    expect(after[0]?.bytes).not.toEqual(before[0]?.bytes);
    const text = await pdf(out).toText();
    expect(text).toContain(REDACTION.secret);
    expect(text).toContain(REDACTION.keep);
    // At 72 dpi, pixels are points: red over the area, the rule below it still drawn.
    const [page] = await pdf(out).toImages({ pages: [1], dpi: 72 });
    const pixels = await decodePng(page?.bytes ?? new Uint8Array());
    const at = (x: number, y: number): number[] => {
      const i = (y * pixels.width + x) * 4;
      return [...pixels.data.subarray(i, i + 3)];
    };
    const { area } = REDACTION;
    for (const [x, y] of [
      [area.x + 10, area.y + 10],
      [area.x + 50, area.y + 60],
      [area.x + area.width - 10, area.y + area.height - 10],
    ] as const) {
      expect(at(x, y), `${x},${y}`).toEqual([255, 0, 0]);
    }
    // The rule at y = 600 (user space): public y ≈ 242.
    const darkest = Math.min(...[240, 241, 242, 243].map((y) => at(450, y)[0] ?? 255));
    expect(darkest).toBeLessThan(128);
  });

  it('removes text on a rotated page and keeps the rest of the line', async () => {
    const out = await pdf(await input())
      .redact({ text: ['Rotated'] })
      .save();
    const text = await pdf(out).toText({ pages: [2] });
    const first = await pdf(out).toText({ pages: [1] });
    expect(first).toContain(REDACTION.keep);
    expect(text).not.toContain('Rotated');
    expect(text).toContain('page');
  });

  it.each([0, 90, 180, 270])('removes matched text drawn at %s°', async (angle) => {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    doc.addPage([400, 400]).drawText('Keep, SECRET-42, (this)', {
      x: 200,
      y: 200,
      size: 12,
      font,
      rotate: degrees(angle),
    });
    const out = await pdf(await doc.save())
      .redact({ text: ['SECRET-42'] })
      .save();
    expectGone(await everything(out), 'SECRET-42');
    const text = await pdf(out).toText();
    expect(text).not.toMatch(/[SECRT\d-]/);
    expect(text).toContain('Keep,');
    expect(text).toContain('(this)');
  });

  it('draws the overlay text', async () => {
    const out = await pdf(await input())
      .redact({ text: [REDACTION.secret], overlayText: '[REDACTED]' })
      .save();
    const text = await pdf(out).toText();
    expect(text).toContain('[REDACTED]');
    expect(text).not.toContain(REDACTION.secret);
  });

  it('detects and removes personal data everywhere, and leaves look-alikes', async () => {
    const out = await pdf(await readFile(corpusUrl('personal-data.pdf')))
      .redact({
        detect: ['email', 'phone', 'iban', 'credit-card', 'fr-nir', 'fr-siret', 'date-of-birth'],
      })
      .save();
    const all = await everything(out);
    for (const value of [...Object.values(PERSONAL_DATA.found), PERSONAL_DATA.fieldIban]) {
      expectGone(all, value);
    }
    const text = await pdf(out).toText();
    for (const value of PERSONAL_DATA.lookAlikes) expect(text).toContain(value);
    expect(text).toContain('Customer: Jane Doe');
    expect(text).toContain('Date of birth:');
    const doc = await PDFDocument.load(out, { updateMetadata: false });
    expect(doc.getForm().getFields()).toHaveLength(0);
    expect(doc.getSubject()).toBe('Customer ');
  });

  it('refuses empty arguments, bad pages and incremental saves', async () => {
    const bytes = await input();
    const empty = await pdf(bytes)
      .redact({})
      .save()
      .catch((e: unknown) => e);
    expect(isPdfBastionError(empty, 'INVALID_ARGUMENT')).toBe(true);
    const page = await pdf(bytes)
      .redact({ areas: [{ page: 9, rect: { x: 0, y: 0, width: 10, height: 10 } }] })
      .save()
      .catch((e: unknown) => e);
    expect(isPdfBastionError(page, 'INVALID_ARGUMENT')).toBe(true);
    const incremental = await pdf(bytes)
      .redact({ text: ['x'] })
      .save({ incremental: true })
      .catch((e: unknown) => e);
    expect(isPdfBastionError(incremental, 'INVALID_RECIPE')).toBe(true);
    const detector = await pdf(bytes)
      .redact({ detect: ['passport' as 'email'] })
      .save()
      .catch((e: unknown) => e);
    expect(isPdfBastionError(detector, 'INVALID_ARGUMENT')).toBe(true);
  });
});
