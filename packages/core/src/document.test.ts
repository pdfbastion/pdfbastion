/**
 * Text extraction, search, repair and `openDocument()` in Node, in a worker of its own and on
 * the calling thread.
 */
import {
  degrees,
  type PDFArray,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFString,
  type PDFTextField,
  StandardFonts,
} from '@cantoo/pdf-lib';
import { corpusUrl, loadPdf, PERSONAL_DATA, samplePdf } from '@pdfbastion/test-utils';
import { afterAll, afterEach, describe, expect, it } from 'vitest';

import { resetConfig } from './config.ts';
import {
  configure,
  type FormField,
  isPdfBastionError,
  openDocument,
  pdf,
  type PdfBastionError,
} from './index.ts';
import { shutdownWorkerPool } from './runtime/run.ts';

// This package has no Node typings: the few Node APIs used here are typed by hand.
const fsModule = 'node:fs/promises';
const fs = (await import(fsModule)) as { readFile: (url: URL) => Promise<Uint8Array> };
const corpus = async (name: string): Promise<Uint8Array> =>
  new Uint8Array(await fs.readFile(corpusUrl(name)));

afterEach(() => {
  resetConfig();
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

/** A copy of `bytes` whose `startxref` points nowhere: readers must rebuild the xref table. */
function brokenXref(bytes: Uint8Array): Uint8Array {
  const text = new TextDecoder('latin1').decode(bytes);
  const at = text.lastIndexOf('startxref');
  const tail = new TextEncoder().encode('startxref\n999999\n%%EOF\n');
  const out = new Uint8Array(at + tail.length);
  out.set(bytes.subarray(0, at));
  out.set(tail, at);
  return out;
}

/** One page rotated 90°, with a note and its popup, and a highlight stored inline. */
async function annotatedPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const page = doc.addPage([200, 100]);
  page.node.set(PDFName.of('Rotate'), doc.context.obj(90));
  const popup = doc.context.register(
    doc.context.obj({ Type: 'Annot', Subtype: 'Popup', Rect: [0, 0, 50, 50] }),
  );
  const note = doc.context.register(
    doc.context.obj({
      Type: 'Annot',
      Subtype: 'Text',
      Rect: [10, 20, 30, 40],
      Contents: PDFString.of('Check this'),
      T: PDFString.of('Ann'),
      Popup: popup,
    }),
  );
  const inline = doc.context.obj({ Type: 'Annot', Subtype: 'Highlight', Rect: [100, 50, 150, 60] });
  page.node.set(PDFName.of('Annots'), doc.context.obj([note, popup, inline]));
  return doc.save();
}

/** Two lines of 14 pt text from the middle of a 400×400 page, running at `angle` degrees. */
async function turnedPdf(angle: number): Promise<Uint8Array> {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([400, 400]);
  const [cos, sin] = [Math.cos((angle * Math.PI) / 180), Math.sin((angle * Math.PI) / 180)];
  for (const [i, line] of TURNED_LINES.entries()) {
    const down = i * 18;
    const at = { x: 200 + sin * down, y: 200 - cos * down };
    page.drawText(line, { ...at, size: 14, font, rotate: degrees(angle) });
  }
  return doc.save();
}

/** The comma and the quote sit below and above the other glyphs. */
const TURNED_LINES = ["Ab, (cd) 'ef'", 'Second line'] as const;

/** A 400×400 page with one Helvetica text, shown with the given operators before `Tj`. */
async function operatorsPdf(operators: string, text: string): Promise<Uint8Array> {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const page = doc.addPage([400, 400]);
  const F1 = doc.context.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: 'Helvetica' });
  page.node.set(PDFName.of('Resources'), doc.context.obj({ Font: { F1 } }));
  const content = doc.context.stream(`BT ${operators} (${text}) Tj ET`);
  page.node.set(PDFName.of('Contents'), doc.context.register(content));
  return doc.save();
}

describe('toText', () => {
  it.each(['simple.pdf', 'rotated.pdf', 'mixed-sizes.pdf', 'form-fields.pdf'])(
    'extracts the text of %s',
    async (name) => {
      expect(await pdf(await corpus(name)).toText()).toMatchSnapshot();
    },
  );

  it('separates pages with a form feed and reads only the selected pages', async () => {
    const text = await pdf(await corpus('rotated.pdf')).toText({ pages: [3, 1, 3] });
    expect(text).toBe('Page p1, /Rotate 0\fPage p3, /Rotate 180');
  });

  it('gives runs with boxes in displayed-page coordinates, whatever the rotation', async () => {
    const runs = await pdf(await corpus('rotated.pdf')).toText({ withPositions: true });
    expect(runs.map((run) => [run.page, run.text, run.fontSize])).toEqual([
      [1, 'Page p1, /Rotate 0', 14],
      [2, 'Page p2, /Rotate 90', 14],
      [3, 'Page p3, /Rotate 180', 14],
      [4, 'Page p4, /Rotate 270', 14],
    ]);
    // The text sits 72 pt from the left edge and about 70 pt from the top of the unrotated page.
    const [p1, p2, p3, p4] = runs.map((run) => run.area);
    expect(p1?.x).toBeCloseTo(73, 0);
    expect(p1?.y).toBeGreaterThan(55);
    expect(p1?.y).toBeLessThan(75);
    // 90°: that edge is now the right side, and the line runs down.
    expect(p2?.height).toBeGreaterThan(p2?.width ?? 0);
    expect(p2?.x).toBeGreaterThan(841.89 - 85);
    // 180°: the line is near the bottom; 270°: near the left side.
    expect(p3?.y).toBeGreaterThan(841.89 - 85);
    expect(p4?.x).toBeLessThan(85);
    expect(runs).toMatchSnapshot();
  });

  // Counterclockwise angles, and the box of the first line from the top-left corner.
  it.each([
    [0, { x: 200.2, y: 189.74, width: 68.91, height: 13.15 }],
    [90, { x: 189.74, y: 130.89, width: 13.15, height: 68.91 }],
    [180, { x: 130.89, y: 197.12, width: 68.91, height: 13.15 }],
    [270, { x: 197.12, y: 200.2, width: 13.15, height: 68.91 }],
  ])('gives one run per line for text drawn at %s°', async (angle, expected) => {
    const bytes = await turnedPdf(angle);
    const runs = await pdf(bytes).toText({ withPositions: true });
    expect(runs.map((run) => run.text).sort()).toEqual(TURNED_LINES);
    const box = runs.find((run) => run.text === TURNED_LINES[0])?.area;
    for (const key of ['x', 'y', 'width', 'height'] as const) {
      expect(box?.[key], key).toBeCloseTo(expected[key], 1);
    }

    // A match has the same box, and one per line when it spans lines.
    await using doc = await openDocument(bytes);
    const [hit] = await doc.search(TURNED_LINES[0]);
    expect(hit?.areas).toEqual([box]);
    const [both] = await doc.search(runs.map((run) => run.text).join(' '));
    expect(both?.areas).toEqual(runs.map((run) => run.area));
  });

  it.each([
    ['unit size', '/F1 1 Tf 12 0 0 12 100 300 Tm'],
    ['unit size at 90°', '/F1 1 Tf 0 12 -12 0 100 100 Tm'],
    ['negative size', '/F1 -12 Tf -1 0 0 -1 100 300 Tm'],
    ['negative size at 90°', '/F1 -12 Tf 0 -1 1 0 100 100 Tm'],
    ['stretched', '/F1 1 Tf 18 0 0 12 100 300 Tm'],
    ['stretched at 90°', '/F1 1 Tf 0 18 -12 0 100 100 Tm'],
    ['slanted', '/F1 1 Tf 12 0 4 12 100 300 Tm'],
    ['slanted at 90°', '/F1 1 Tf 0 12 -12 4 100 100 Tm'],
    ['large size scaled down', '/F1 120 Tf 0.1 0 0 0.1 100 300 Tm'],
  ])('gives one run with the displayed font size: %s', async (_, operators) => {
    const bytes = await operatorsPdf(operators, 'Some, size words');
    const runs = await pdf(bytes).toText({ withPositions: true });
    expect(runs.map((run) => [run.text, run.fontSize])).toEqual([['Some, size words', 12]]);
  });

  it('gives one run for page numbers on rotated pages', async () => {
    const out = await pdf(await corpus('rotated.pdf'))
      .pageNumbers({ format: 'X000002' })
      .save();
    const runs = await pdf(out).toText({ withPositions: true });
    const stamps = runs.filter((run) => run.text === 'X000002');
    expect(stamps.map((run) => run.page)).toEqual([1, 2, 3, 4]);
    // Upright on the displayed page.
    for (const { area } of stamps) expect(area.width).toBeGreaterThan(area.height * 3);
    expect(runs).toHaveLength(8);
  });

  it('reads the text after steps on another engine', async () => {
    const text = await pdf(await corpus('rotated.pdf'))
      .removePages([1, 2])
      .toText();
    expect(text).toBe('Page p3, /Rotate 180\fPage p4, /Rotate 270');
  });

  it('reads encrypted documents with their password', async () => {
    const text = await pdf(await corpus('encrypted-aes256.pdf'), { password: 'user' }).toText();
    expect(text.split('\f')).toHaveLength(2);
  });
});

describe('repair', () => {
  it('rewrites a file whose cross-reference table is broken', async () => {
    const out = await pdf(brokenXref(await corpus('bookmarks.pdf')))
      .repair()
      .save();
    const repaired = await loadPdf(out);
    expect(repaired.getPageCount()).toBe(6);
    expect(new TextDecoder('latin1').decode(out.subarray(-1024))).toMatch(/startxref\s+\d+/);
  });

  it('can be followed by other steps', async () => {
    const out = await pdf(brokenXref(await corpus('rotated.pdf')))
      .repair()
      .removePages([1])
      .save();
    expect((await loadPdf(out)).getPageCount()).toBe(3);
  });

  it('rejects what is not a PDF at all', async () => {
    const error = await rejection(
      pdf(new TextEncoder().encode('hello, not a pdf')).repair().save(),
    );
    expect(error.code).toBe('CORRUPT_FILE');
  });
});

describe.each([
  ['in its own worker', true],
  ['on this thread', false],
])('openDocument %s', (_label, workers) => {
  const setup = (): void => {
    configure({ workers: { enabled: workers } });
  };

  it('gives pages with their size, text and renders', async () => {
    setup();
    await using doc = await openDocument(await corpus('rotated.pdf'));
    expect(doc.pageCount).toBe(4);
    const page = await doc.getPage(2);
    expect([page.number, page.width, page.height, page.rotation]).toEqual([2, 841.89, 595.28, 90]);
    expect(await page.text()).toBe('Page p2, /Rotate 90');
    const [run] = await page.text({ withPositions: true });
    expect(run?.text).toBe('Page p2, /Rotate 90');
    const image = await page.render({ dpi: 36, format: 'jpeg' });
    expect([image.page, image.width, image.height, image.mimeType]).toEqual([
      2,
      421,
      298,
      'image/jpeg',
    ]);
    expect((await doc.getPage(-1)).number).toBe(4);
  });

  it('searches text, across white space and with a RegExp', async () => {
    setup();
    await using doc = await openDocument(await corpus('rotated.pdf'));
    const hits = await doc.search('page  P3,');
    expect(hits).toHaveLength(1);
    expect(hits[0]?.page).toBe(3);
    expect(hits[0]?.text).toBe('Page p3,');
    expect(hits[0]?.areas).toHaveLength(1);
    const rotate = await doc.search(/Rotate (\d+)/, { pages: [2, 4] });
    expect(rotate.map((hit) => [hit.page, hit.text])).toEqual([
      [2, 'Rotate 90'],
      [4, 'Rotate 270'],
    ]);
    // The match box lies inside the line's box.
    const [line] = await (await doc.getPage(2)).text({ withPositions: true });
    const [box] = rotate[0]?.areas ?? [];
    expect(box?.y).toBeGreaterThanOrEqual((line?.area.y ?? 0) - 0.01);
    expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual(
      (line?.area.y ?? 0) + (line?.area.height ?? 0) + 0.01,
    );
    expect((await rejection(doc.search('  '))).code).toBe('INVALID_ARGUMENT');
  });

  it('finds personal data with its detector and boxes, and skips look-alikes', async () => {
    setup();
    await using doc = await openDocument(await corpus('personal-data.pdf'));
    const hits = await doc.findPersonalData([
      'email',
      'phone',
      'iban',
      'credit-card',
      'fr-nir',
      'fr-siret',
      'fr-siren',
      'date-of-birth',
    ]);
    expect(hits.map((hit) => [hit.detector, hit.text])).toEqual(
      Object.entries(PERSONAL_DATA.found),
    );
    for (const hit of hits) {
      expect(hit.page).toBe(1);
      expect(hit.areas).toHaveLength(1);
      expect(hit.areas[0]?.x).toBeGreaterThan(72);
    }
    const emails = await doc.findPersonalData(['email']);
    expect(emails.map((hit) => hit.text)).toEqual([PERSONAL_DATA.found.email]);
    expect((await rejection(doc.findPersonalData([]))).code).toBe('INVALID_ARGUMENT');
    const unknown = doc.findPersonalData(['passport' as 'email']);
    expect((await rejection(unknown)).code).toBe('INVALID_ARGUMENT');
  });

  it('reads the form fields and their values', async () => {
    setup();
    await using doc = await openDocument(await corpus('form-fields.pdf'));
    const fields = await doc.formFields();
    expect(fields.map((field) => [field.name, field.type])).toEqual([
      ['name', 'text'],
      ['code', 'text'],
      ['notes', 'text'],
      ['agree', 'checkbox'],
      ['size', 'radio'],
      ['country', 'dropdown'],
      ['languages', 'listbox'],
    ]);
    const size = fields.find((field) => field.name === 'size');
    expect(size?.options).toEqual(['S', 'M', 'L']);
    expect(size?.value).toBeNull();
    const name = fields.find((field) => field.name === 'name');
    expect(name?.page).toBe(1);
    expect(name?.area?.width).toBeGreaterThan(0);
    expect(await doc.formValues()).toEqual({
      name: '',
      code: '',
      notes: '',
      agree: false,
      country: [],
      languages: [],
    });
    await using plain = await openDocument(await corpus('simple.pdf'));
    expect(await plain.formFields()).toEqual([]);
    expect(await plain.formValues()).toEqual({});
  });

  describe('places of form fields', () => {
    /** Two pages, the second one turned, and a field with a widget on each. */
    async function twoPlaces(
      change: (doc: PDFDocument, field: PDFTextField) => void = () => undefined,
    ): Promise<Uint8Array> {
      const doc = await PDFDocument.create({ updateMetadata: false });
      const first = doc.addPage([300, 400]);
      const second = doc.addPage([300, 400]);
      second.setRotation(degrees(90));
      const field = doc.getForm().createTextField('name');
      const box = { width: 100, height: 20, borderWidth: 0 };
      field.addToPage(first, { x: 10, y: 350, ...box });
      field.addToPage(second, { x: 30, y: 40, ...box });
      change(doc, field);
      return doc.save();
    }
    const FIRST = { page: 1, area: { x: 10, y: 30, width: 100, height: 20 } };
    const SECOND = { page: 2, area: { x: 40, y: 30, width: 20, height: 100 } };

    async function read(bytes: Uint8Array): Promise<FormField | undefined> {
      await using doc = await openDocument(bytes);
      return (await doc.formFields())[0];
    }

    it('gives them all, in the frame of each page', async () => {
      setup();
      const field = await read(await twoPlaces());
      expect(field?.widgets).toEqual([FIRST, SECOND]);
      expect(field).toMatchObject(FIRST);
    });

    it('finds the page from its annotations when the widget does not name it', async () => {
      setup();
      const field = await read(
        await twoPlaces((_, { acroField }) => {
          for (const widget of acroField.getWidgets()) widget.dict.delete(PDFName.of('P'));
        }),
      );
      expect(field?.widgets).toEqual([FIRST, SECOND]);
    });

    it('leaves out a widget that no page shows', async () => {
      setup();
      const hide = (numbers: number[]) =>
        twoPlaces((doc, { acroField }) => {
          for (const number of numbers) {
            acroField.getWidgets()[number]?.dict.delete(PDFName.of('P'));
            doc.getPage(number).node.delete(PDFName.of('Annots'));
          }
        });
      const second = await read(await hide([0]));
      expect(second?.widgets).toEqual([SECOND]);
      expect(second).not.toHaveProperty('page');
      expect(await read(await hide([0, 1]))).not.toHaveProperty('widgets');
    });

    it('reads a field whose limits or places are damaged', async () => {
      setup();
      const field = await read(
        await twoPlaces((_, { acroField }) => {
          acroField.dict.set(PDFName.of('MaxLen'), PDFName.of('Many'));
          acroField.getWidgets()[1]?.dict.set(PDFName.of('Rect'), PDFName.of('None'));
        }),
      );
      expect(field).not.toHaveProperty('maxLength');
      expect(field?.widgets).toHaveLength(2);
    });

    it('names the options that the file gives apart from the buttons', async () => {
      setup();
      const doc = await PDFDocument.create({ updateMetadata: false });
      const page = doc.addPage([300, 400]);
      const group = doc.getForm().createRadioGroup('size');
      for (const [index, option] of ['a', 'b'].entries()) {
        group.addOptionToPage(option, page, { x: 10 + index * 50, y: 350, width: 10, height: 10 });
      }
      const labels = ['Petit', 'Très grand'].map((text) => PDFHexString.fromText(text));
      group.acroField.dict.set(PDFName.of('Opt'), doc.context.obj(labels));
      const field = await read(await doc.save());
      expect(field?.options).toEqual(['Petit', 'Très grand']);
      expect(field?.widgets?.map(({ option }) => option)).toEqual(['Petit', 'Très grand']);
    });
  });

  it('lists annotations with their ids, in displayed-page coordinates', async () => {
    setup();
    await using doc = await openDocument(await annotatedPdf());
    const annotations = await doc.annotations();
    expect(annotations).toEqual([
      {
        id: expect.stringMatching(/^\d+-0$/) as string,
        type: 'note',
        page: 1,
        // Rotated 90°: user (x, y) shows at (y, x) from the top-left corner.
        area: { x: 20, y: 10, width: 20, height: 20 },
        contents: 'Check this',
        author: 'Ann',
      },
      { id: 'p1-2', type: 'highlight', page: 1, area: { x: 50, y: 100, width: 10, height: 50 } },
    ]);
    expect(await doc.annotations({ pages: 'first' })).toHaveLength(2);
    expect((await rejection(doc.annotations({ pages: [2] }))).code).toBe('PAGE_OUT_OF_RANGE');
  });

  it('stops any read on abort, and stays open', async () => {
    setup();
    await using doc = await openDocument(await samplePdf({ pages: 1 }));
    const signal = AbortSignal.abort();
    for (const read of [
      doc.info({ signal }),
      doc.formFields({ signal }),
      doc.formValues({ signal }),
      doc.annotations({ signal }),
      doc.attachments({ signal }),
      doc.attachment('a', { signal }),
      doc.bookmarks({ signal }),
      doc.layers({ signal }),
      doc.pageLabels({ signal }),
    ]) {
      expect((await rejection(read)).code).toBe('ABORTED');
    }
    expect(await doc.annotations()).toEqual([]);
  });

  it('reads attachments and bookmarks', async () => {
    setup();
    const file = new TextEncoder().encode('id,total\n1,42\n');
    const withFile = await PDFDocument.load(await samplePdf({ pages: 3 }));
    await withFile.attach(file, 'data.csv', { mimeType: 'text/csv', description: 'Totals' });
    // Outline: One (page 1) > One.a (page 2), then Three (page 3).
    const context = withFile.context;
    const pages = withFile.getPages();
    const dest = (index: number): PDFArray =>
      context.obj([pages[index]?.ref ?? null, PDFName.of('Fit')]);
    const root = context.nextRef();
    const [one, child, three] = [context.nextRef(), context.nextRef(), context.nextRef()];
    context.assign(root, context.obj({ Type: 'Outlines', First: one, Last: three, Count: 3 }));
    context.assign(
      one,
      context.obj({
        Title: PDFString.of('One'),
        Parent: root,
        Next: three,
        First: child,
        Last: child,
        Count: 1,
        Dest: dest(0),
      }),
    );
    context.assign(
      child,
      context.obj({ Title: PDFString.of('One.a'), Parent: one, Dest: dest(1) }),
    );
    context.assign(
      three,
      context.obj({ Title: PDFString.of('Three'), Parent: root, Prev: one, Dest: dest(2) }),
    );
    withFile.catalog.set(PDFName.of('Outlines'), root);
    const input = await withFile.save();
    await using doc = await openDocument(input);
    expect(await doc.attachments()).toEqual([{ name: 'data.csv', size: file.length }]);
    const attachment = await doc.attachment('data.csv');
    expect([attachment.name, attachment.mimeType]).toEqual(['data.csv', 'text/csv']);
    expect(new TextDecoder().decode(attachment.bytes)).toBe('id,total\n1,42\n');
    expect((await rejection(doc.attachment('nope.txt'))).code).toBe('INVALID_ARGUMENT');
    expect(await doc.bookmarks()).toEqual([
      { title: 'One', page: 1, children: [{ title: 'One.a', page: 2, children: [] }] },
      { title: 'Three', page: 3, children: [] },
    ]);
    expect((await doc.info()).attachmentCount).toBe(1);
  });

  it('opens encrypted documents with their password', async () => {
    setup();
    const bytes = await corpus('encrypted-aes256.pdf');
    expect((await rejection(openDocument(bytes))).code).toBe('PASSWORD_REQUIRED');
    expect((await rejection(openDocument(bytes, { password: 'nope' }))).code).toBe(
      'WRONG_PASSWORD',
    );
    await using doc = await openDocument(bytes, { password: 'user' });
    expect((await doc.info()).encryption?.algorithm).toBe('aes-256');
  });

  it('rejects calls after close, bad pages and aborted calls', async () => {
    setup();
    const doc = await openDocument(await corpus('simple.pdf'));
    expect((await rejection(doc.getPage(0))).code).toBe('INVALID_ARGUMENT');
    expect((await rejection(doc.getPage(9))).code).toBe('PAGE_OUT_OF_RANGE');
    const controller = new AbortController();
    controller.abort();
    expect((await rejection(doc.search('p', { signal: controller.signal }))).code).toBe('ABORTED');
    await doc.close();
    await doc.close();
    expect((await rejection(doc.info())).code).toBe('INVALID_ARGUMENT');
  });

  it('rejects files that are not PDFs and documents above maxPages', async () => {
    setup();
    expect((await rejection(openDocument(new Uint8Array([1, 2, 3])))).code).toBe('CORRUPT_FILE');
    configure({ workers: { enabled: workers }, limits: { maxPages: 2 } });
    expect((await rejection(openDocument(await corpus('simple.pdf')))).code).toBe('LIMIT_EXCEEDED');
  });
});
