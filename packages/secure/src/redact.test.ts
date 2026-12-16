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
  PDFString,
  StandardFonts,
} from '@cantoo/pdf-lib';
import {
  isPdfBastionError,
  openDocument,
  pdf,
  type PdfBastionWarning,
  use,
} from '@pdfbastion/core';
import { corpusUrl, PERSONAL_DATA, REDACTION, testFont } from '@pdfbastion/test-utils';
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
      .redact({ areas: [{ page: 1, area: REDACTION.area }], fill: '#ff0000' })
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
      .redact({ areas: [{ page: 9, area: { x: 0, y: 0, width: 10, height: 10 } }] })
      .save()
      .catch((e: unknown) => e);
    expect(isPdfBastionError(page, 'PAGE_OUT_OF_RANGE')).toBe(true);
    const incremental = await pdf(bytes)
      .redact({ text: ['x'] })
      .save({ incremental: true })
      .catch((e: unknown) => e);
    expect(isPdfBastionError(incremental, 'INVALID_ARGUMENT')).toBe(true);
    const detector = await pdf(bytes)
      .redact({ detect: ['passport' as 'email'] })
      .save()
      .catch((e: unknown) => e);
    expect(isPdfBastionError(detector, 'INVALID_ARGUMENT')).toBe(true);
  });
});

/**
 * A page as OCR software writes it: the picture of a page, and invisible text over it in a font
 * whose glyphs are empty. The baseline is that of the picture's text, so `g` goes below it.
 */
async function scanReadByOcr(options: {
  readonly font: 'embedded' | 'missing';
  readonly mode: 0 | 3;
  readonly angle: 0 | 90 | 180 | 270;
}): Promise<Uint8Array> {
  const drawn = await PDFDocument.create({ updateMetadata: false });
  const sheet = drawn.addPage([300, 120]);
  const helvetica = await drawn.embedFont(StandardFonts.Helvetica);
  sheet.drawText('Public', { x: 20, y: 84, size: 24, font: helvetica });
  sheet.drawText('Dr Hgjpqy', { x: 20, y: 50, size: 24, font: helvetica });
  sheet.drawText('Visible', { x: 20, y: 14, size: 24, font: helvetica });
  const [picture] = await pdf(await drawn.save()).toImages({ dpi: 144 });

  const doc = await PDFDocument.create({ updateMetadata: false });
  const { context } = doc;
  const page = doc.addPage([300, 120]);
  page.setRotation(degrees(options.angle));
  page.drawImage(await doc.embedPng(picture?.bytes ?? new Uint8Array()), {
    x: 0,
    y: 0,
    width: 300,
    height: 120,
  });
  const descriptor = context.register(
    context.obj({
      Type: 'FontDescriptor',
      FontName: 'GlyphLessFont',
      Flags: 5,
      FontBBox: [0, 0, 500, 1000],
      ItalicAngle: 0,
      Ascent: 1000,
      Descent: -1,
      CapHeight: 1000,
      StemV: 80,
      ...(options.font === 'embedded'
        ? { FontFile2: context.register(context.flateStream(testFont(' '))) }
        : {}),
    }),
  );
  const descendant = context.register(
    context.obj({
      Type: 'Font',
      Subtype: 'CIDFontType2',
      BaseFont: 'GlyphLessFont',
      // Every character is glyph 1, the empty one.
      CIDToGIDMap: context.register(
        context.flateStream(new Uint8Array(131_072).map((_, i) => i % 2)),
      ),
      DW: 500,
      CIDSystemInfo: {
        Registry: PDFString.of('Adobe'),
        Ordering: PDFString.of('Identity'),
        Supplement: 0,
      },
      FontDescriptor: descriptor,
    }),
  );
  const toUnicode = context.register(
    context.flateStream(
      '/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /Adobe-Identity-UCS def /CMapType 2 def 1 begincodespacerange <0000> <FFFF> endcodespacerange 1 beginbfrange <0000> <FFFF> <0000> endbfrange endcmap end end',
    ),
  );
  page.node.setFontDictionary(
    PDFName.of('Ocr'),
    context.register(
      context.obj({
        Type: 'Font',
        Subtype: 'Type0',
        BaseFont: 'GlyphLessFont',
        Encoding: 'Identity-H',
        DescendantFonts: [descendant],
        ToUnicode: toUnicode,
      }),
    ),
  );
  const word = (text: string, y: number): string => {
    const stretch = (helvetica.widthOfTextAtSize(text, 24) / (text.length * 12)) * 100;
    const hex = [...text].map((c) => c.charCodeAt(0).toString(16).padStart(4, '0')).join('');
    return `${stretch} Tz 1 0 0 1 20 ${y} Tm <${hex}> Tj`;
  };
  page.node.addContentStream(
    context.register(
      context.flateStream(
        `BT /Ocr 24 Tf ${options.mode} Tr ${word('Public', 84)} ${word('Dr Hgjpqy', 50)} ${word('Visible', 14)} ET`,
      ),
    ),
  );
  return doc.save();
}

describe('redact on an area with no text under it', () => {
  const empty = { x: 200, y: 240, width: 50, height: 40 };
  const overText = { x: 15, y: 75, width: 270, height: 35 };

  async function twoPages(angle = 0): Promise<Uint8Array> {
    const doc = await PDFDocument.create({ updateMetadata: false });
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const page = doc.addPage([300, 300]);
    page.drawText('Secret line', { x: 20, y: 200, size: 20, font });
    page.drawText('Public line', { x: 20, y: 150, size: 20, font });
    page.setRotation(degrees(angle));
    doc.addPage([300, 300]);
    return doc.save();
  }

  /** The gray level at a point of a page, in points from its top-left corner. */
  async function level(bytes: Uint8Array, page: number, x: number, y: number): Promise<number> {
    const image = (await pdf(bytes).toImages({ dpi: 72 }))[page - 1];
    const { data, width } = await decodePng(image?.bytes ?? new Uint8Array());
    return data[(y * width + x) * 4] ?? -1;
  }

  it.each([0, 90, 180, 270])('draws the box and keeps the text, page turned %i°', async (angle) => {
    const area = { x: 130, y: 5, width: 20, height: 10 };
    const out = await pdf(await twoPages(angle))
      .redact({ areas: [{ page: 1, area }] })
      .save();
    const text = await pdf(out).toText();
    expect(text).toContain('Secret line');
    expect(text).toContain('Public line');
    expect(await level(out, 1, 140, 10)).toBe(0);
  });

  it('accepts a page without any content', async () => {
    const out = await pdf(await twoPages())
      .redact({ areas: [{ page: 2, area: empty }] })
      .save();
    expect(await level(out, 2, 225, 260)).toBe(0);
    expect(await level(out, 2, 100, 100)).toBe(255);
  });

  it.each([
    ['before', [empty, overText]],
    ['after', [overText, empty]],
    ['twice over the same text', [overText, overText]],
  ])('still removes the text under the other areas: %s', async (_, areas) => {
    const out = await pdf(await twoPages())
      .redact({ areas: areas.map((area) => ({ page: 1, area })) })
      .save();
    expect((await pdf(out).toText()).trim()).toBe('Public line');
    expectGone(await everything(out), 'Secret');
  });

  it('keeps the lines a box only touches', async () => {
    const [run] = await pdf(await twoPages()).toText({ withPositions: true });
    const line = run?.area ?? empty;
    const out = await pdf(await twoPages())
      .redact({ areas: [{ page: 1, area: { ...line, y: line.y + line.height, height: 5 } }] })
      .save();
    expect(await pdf(out).toText()).toContain('Secret line');
  });
});

describe('redact on a scan read by OCR', () => {
  it.each([
    { font: 'embedded', mode: 3, angle: 0 },
    { font: 'embedded', mode: 3, angle: 90 },
    { font: 'embedded', mode: 3, angle: 180 },
    { font: 'embedded', mode: 3, angle: 270 },
    { font: 'missing', mode: 3, angle: 0 },
    // Some software leaves the text "visible", since its glyphs draw nothing.
    { font: 'embedded', mode: 0, angle: 0 },
  ] as const)(
    'covers the word in the picture: $font font, mode $mode, page turned $angle°',
    async (options) => {
      const input = await scanReadByOcr(options);
      const out = await pdf(input)
        .redact({ text: ['Dr Hgjpqy'] })
        .save();
      expect((await pdf(out).toText()).split('\n').sort()).toEqual(['Public', 'Visible']);

      // In the picture itself, without what the page draws over it.
      const [image] = await pdf(out).extractImages();
      const { data, width, height } = await decodePng(image?.bytes ?? new Uint8Array());
      const inRow = (y: number): number[] => {
        const row = Math.round(((120 - y) / 120) * height);
        return Array.from({ length: width }, (_, x) => data[(row * width + x) * 4] ?? 0);
      };
      const right = 20 + 105; // the word is 106 points wide
      const word = (y: number): number[] =>
        inRow(y).slice(Math.round((21 / 300) * width), Math.round(((right - 1) / 300) * width));
      // From the top of the capitals to the bottom of g, j, p, q and y: one color, nothing to read.
      for (const y of [67, 62, 56, 52, 48, 46]) {
        expect(new Set(word(y)).size, `row at ${y}`).toBe(1);
      }
      // The lines around it are still there.
      expect(new Set(inRow(92)).size).toBeGreaterThan(1);
      expect(new Set(inRow(22)).size).toBeGreaterThan(1);
    },
  );

  it.each([
    { font: 'embedded', mode: 3, angle: 0 },
    { font: 'embedded', mode: 3, angle: 90 },
    { font: 'embedded', mode: 3, angle: 180 },
    { font: 'embedded', mode: 3, angle: 270 },
    { font: 'missing', mode: 3, angle: 0 },
    { font: 'embedded', mode: 0, angle: 0 },
  ] as const)(
    'removes the hidden text under an area that stops above its baseline: $font font, mode $mode, page turned $angle°',
    async (options) => {
      // The word in the picture: x 20 to 126, capitals from y 50 to 67 (y up), page 300 × 120.
      const [left, right, bottom, top] = [18, 128, 53, 69];
      const area = {
        0: { x: left, y: 120 - top, width: right - left, height: top - bottom },
        90: { x: bottom, y: left, width: top - bottom, height: right - left },
        180: { x: 300 - right, y: bottom, width: right - left, height: top - bottom },
        270: { x: 120 - top, y: 300 - right, width: top - bottom, height: right - left },
      }[options.angle];
      const out = await pdf(await scanReadByOcr(options))
        .redact({ areas: [{ page: 1, area }] })
        .save();
      expect((await pdf(out).toText()).split('\n').sort()).toEqual(['Public', 'Visible']);
    },
  );

  it('gives search() boxes as high as the line', async () => {
    await using doc = await openDocument(
      await scanReadByOcr({ font: 'embedded', mode: 3, angle: 0 }),
    );
    const [hit] = await doc.search('Hgjpqy');
    const box = hit?.areas[0];
    expect(box?.height).toBeCloseTo(28.8, 0);
    expect(box?.y).toBeCloseTo(120 - 50 - 22.8, 0);
  });
});
