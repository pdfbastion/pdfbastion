import { PDFName, PDFString } from '@cantoo/pdf-lib';
import { encryptedPdf, loadPdf, pageLabels, samplePdf } from '@pdfbastion/test-utils';
import { afterEach, describe, expect, it } from 'vitest';

import type { PdfPipeline, Progress, SaveAllOptions } from './api/pipeline.ts';
import type { PdfBastionWarning } from './api/results.ts';
import { configure, resetConfig } from './config.ts';
import { isPdfBastionError, type ErrorCode } from './errors.ts';
import { pdf, runRecipe } from './pipeline.ts';

afterEach(() => {
  resetConfig();
});

async function rejection(promise: Promise<unknown>): Promise<ErrorCode | 'resolved' | 'other'> {
  try {
    await promise;
    return 'resolved';
  } catch (error) {
    return isPdfBastionError(error) ? error.code : 'other';
  }
}

const labelled = (labels: string[]): Promise<Uint8Array<ArrayBuffer>> =>
  samplePdf({ pages: labels.length, labels });

describe('page operations', () => {
  it('merges at the end, at the start and after a page', async () => {
    const main = await labelled(['a1', 'a2', 'a3']);
    const other = await labelled(['b1', 'b2']);
    expect(await pageLabels(await pdf(main).merge([other]).save())).toEqual([
      'a1',
      'a2',
      'a3',
      'b1',
      'b2',
    ]);
    expect(await pageLabels(await pdf(main).merge([other], { at: 'start' }).save())).toEqual([
      'b1',
      'b2',
      'a1',
      'a2',
      'a3',
    ]);
    expect(
      await pageLabels(
        await pdf(main)
          .merge([other, other], { at: { after: 1 } })
          .save(),
      ),
    ).toEqual(['a1', 'b1', 'b2', 'b1', 'b2', 'a2', 'a3']);
    expect(
      await rejection(
        pdf(main)
          .merge([other], { at: { after: 9 } })
          .save(),
      ),
    ).toBe('PAGE_OUT_OF_RANGE');
  });

  it('extracts, removes and reorders pages', async () => {
    const main = await labelled(['p1', 'p2', 'p3', 'p4']);
    expect(await pageLabels(await pdf(main).extractPages('2-3').save())).toEqual(['p2', 'p3']);
    expect(await pageLabels(await pdf(main).removePages([1, -1]).save())).toEqual(['p2', 'p3']);
    expect(await pageLabels(await pdf(main).reorder([4, 3, 2, 1]).save())).toEqual([
      'p4',
      'p3',
      'p2',
      'p1',
    ]);
    expect(await rejection(pdf(main).removePages('all').save())).toBe('INVALID_ARGUMENT');
    expect(await rejection(pdf(main).reorder([1, 2]).save())).toBe('INVALID_ARGUMENT');
    expect(await rejection(pdf(main).extractPages([5]).save())).toBe('PAGE_OUT_OF_RANGE');
  });

  it('page numbers refer to the document as it is at each step', async () => {
    const main = await labelled(['p1', 'p2', 'p3', 'p4']);
    const out = await pdf(main).removePages([1]).extractPages([1]).save();
    expect(await pageLabels(out)).toEqual(['p2']);
  });

  it('does not write removed pages', async () => {
    const main = await samplePdf({ pages: 20 });
    const out = await pdf(main).extractPages([1]).save();
    expect(out.byteLength).toBeLessThan(main.byteLength / 4);
  });

  it('draws on a page without drawing on its copy', async () => {
    const out = await pdf(await samplePdf({ pages: 1 }))
      .addText({ text: 'Both', at: { x: 50, y: 50 } })
      .duplicate({ pages: [1] })
      .addText({ text: 'Original', at: { x: 50, y: 90 }, pages: [1] })
      .save();
    const copy = await pdf(out).toText({ pages: [2] });
    expect(copy).toContain('Both');
    expect(copy).not.toContain('Original');
  });

  it('rotates, duplicates and inserts blank pages', async () => {
    const main = await labelled(['p1', 'p2']);
    const rotated = await loadPdf(
      await pdf(main)
        .rotate({ pages: [2], degrees: -90 })
        .rotate({ degrees: 180 })
        .save(),
    );
    expect(rotated.getPages().map((p) => p.getRotation().angle)).toEqual([180, 90]);
    expect(
      await pageLabels(
        await pdf(main)
          .duplicate({ pages: [1], copies: 2 })
          .save(),
      ),
    ).toEqual(['p1', 'p1', 'p1', 'p2']);
    const blank = await loadPdf(
      await pdf(main).insertBlank({ after: 1, size: 'Letter' }).insertBlank({ after: 0 }).save(),
    );
    expect(
      blank.getPages().map((p) => [Math.round(p.getWidth()), Math.round(p.getHeight())]),
    ).toEqual([
      [595, 842],
      [595, 842],
      [612, 792],
      [595, 842],
    ]);
  });

  it('keeps keywords of several words apart', async () => {
    const main = await samplePdf();
    for (const keywords of [
      ['annual report', 'finance', 'year 2026'],
      ['annual report'],
      ['one'],
      [],
    ]) {
      const saved = await pdf(main).setMetadata({ keywords }).save();
      expect((await pdf(saved).info()).metadata.keywords ?? []).toEqual(keywords);
    }
    const saved = await pdf(main)
      .setMetadata({ keywords: ['annual report', 'finance'] })
      .save();
    expect((await loadPdf(saved)).getKeywords()).toBe('annual report, finance');
  });

  it('sets and removes metadata, reported by info()', async () => {
    const main = await samplePdf({ title: 'Old' });
    const info = await pdf(main)
      .setMetadata({
        title: null,
        author: 'Jane',
        keywords: ['a', 'b'],
        creationDate: new Date('2020-05-06T00:00:00Z'),
      })
      .info();
    expect(info.metadata.title).toBeUndefined();
    expect(info.metadata.author).toBe('Jane');
    expect(info.metadata.keywords).toEqual(['a', 'b']);
    expect(info.metadata.creationDate?.toISOString()).toBe('2020-05-06T00:00:00.000Z');
  });
});

describe('info', () => {
  it('describes pages, forms, bookmarks and JavaScript', async () => {
    const main = await samplePdf({
      pages: 2,
      javascript: true,
      fields: [{ name: 'fullName', page: 1 }],
      bookmarks: [{ title: 'Intro', page: 1 }],
    });
    const info = await pdf(main).info();
    expect(info.pageCount).toBe(2);
    expect(info.pages[0]).toEqual({ number: 1, width: 595.28, height: 841.89, rotation: 0 });
    expect(info.byteLength).toBe(main.byteLength);
    expect(info.pdfVersion).toMatch(/^\d\.\d$/);
    expect(info.encryption).toBeNull();
    expect(info.form).toEqual({ type: 'acroform', fieldCount: 1 });
    expect(info.hasJavaScript).toBe(true);
    expect(info.fonts).toContainEqual({ name: 'Helvetica', embedded: false });
  });
});

describe('save', () => {
  it('strips JavaScript unless keepJavaScript is set', async () => {
    const main = await samplePdf({ javascript: true });
    expect((await pdf(await pdf(main).save()).info()).hasJavaScript).toBe(false);
    expect((await pdf(await pdf(main).save({ keepJavaScript: true })).info()).hasJavaScript).toBe(
      true,
    );
  });

  it('is byte-identical in deterministic mode', async () => {
    const main = await samplePdf();
    const first = await pdf(main).rotate({ degrees: 90 }).save({ deterministic: true });
    const second = await pdf(main).rotate({ degrees: 90 }).save({ deterministic: true });
    expect(first).toEqual(second);
  });

  it('appends an incremental update that keeps the original bytes', async () => {
    const main = await samplePdf();
    const out = await pdf(main)
      .rotate({ pages: [1], degrees: 90 })
      .save({ incremental: true });
    expect(out.byteLength).toBeGreaterThan(main.byteLength);
    expect(out.subarray(0, main.byteLength)).toEqual(main);
    const reopened = await loadPdf(out);
    expect(reopened.getPage(0).getRotation().angle).toBe(90);
  });
});

describe('forms and bookmarks', () => {
  it('merges form fields and renames clashing names', async () => {
    const one = await samplePdf({ pages: 1, fields: [{ name: 'name', page: 1 }] });
    const two = await samplePdf({
      pages: 1,
      fields: [
        { name: 'name', page: 1 },
        { name: 'city', page: 1 },
      ],
    });
    const warnings: PdfBastionWarning[] = [];
    const out = await pdf(one)
      .merge([two])
      .save({ onWarning: (w) => warnings.push(w) });
    const names = (await loadPdf(out))
      .getForm()
      .getFields()
      .map((f) => f.getName());
    expect(names.sort()).toEqual(['city', 'name', 'name_2']);
    expect(warnings.map((w) => w.code)).toContain('FORM_FIELD_RENAMED');
  });

  it('keeps only the fields of extracted pages', async () => {
    const main = await samplePdf({
      pages: 2,
      fields: [
        { name: 'first', page: 1 },
        { name: 'second', page: 2 },
      ],
    });
    const out = await pdf(main).extractPages([2]).save();
    expect(
      (await loadPdf(out))
        .getForm()
        .getFields()
        .map((f) => f.getName()),
    ).toEqual(['second']);
  });

  it('nests the bookmarks of merged documents under one entry per file', async () => {
    const main = await samplePdf({ pages: 1, bookmarks: [{ title: 'Main', page: 1 }] });
    const other = new Blob([
      await samplePdf({ pages: 2, bookmarks: [{ title: 'Annex start', page: 2 }] }),
    ]);
    const file = new File([other], 'annex.pdf');
    const out = await pdf(main)
      .merge([file])
      .split({ byBookmarks: { level: 1 } })
      .saveAll();
    expect(out.map((f) => f.name)).toEqual(['document-1.pdf', 'document-2.pdf']);
    expect(await pageLabels(out[1]?.bytes ?? new Uint8Array())).toEqual(['p1', 'p2']);
  });
});

describe('split', () => {
  it('splits by ranges and every N pages, naming the parts', async () => {
    const main = new File([await labelled(['p1', 'p2', 'p3', 'p4', 'p5'])], 'report.pdf');
    const ranges = await pdf(main)
      .split({ ranges: ['1-2', [5]], fileName: '{name}-{from}-{to}' })
      .saveAll();
    expect(ranges.map((f) => f.name)).toEqual(['report-1-2.pdf', 'report-5-5.pdf']);
    expect(await pageLabels(ranges[1]?.bytes ?? new Uint8Array())).toEqual(['p5']);
    const every = await pdf(main).split({ every: 2 }).saveAll();
    expect(every.map((f) => f.name)).toEqual(['report-1.pdf', 'report-2.pdf', 'report-3.pdf']);
    expect(every.every((f) => f.mimeType === 'application/pdf')).toBe(true);
  });

  it('splits by bookmarks', async () => {
    const main = await samplePdf({
      pages: 5,
      bookmarks: [
        { title: 'A', page: 2 },
        { title: 'B', page: 4 },
      ],
    });
    const parts = await pdf(main).split({ byBookmarks: {} }).saveAll();
    expect(await Promise.all(parts.map((p) => pageLabels(p.bytes)))).toEqual([
      ['p1'],
      ['p2', 'p3'],
      ['p4', 'p5'],
    ]);
  });

  it('splits by size', async () => {
    const main = await samplePdf({ pages: 6 });
    const single = (await pdf(main).extractPages([1]).save()).byteLength;
    const parts = await pdf(main)
      .split({ maxBytes: Math.max(1024, Math.round(single * 2.5)) })
      .saveAll();
    expect(parts.length).toBeGreaterThan(1);
    expect((await Promise.all(parts.map((p) => pageLabels(p.bytes)))).flat()).toEqual([
      'p1',
      'p2',
      'p3',
      'p4',
      'p5',
      'p6',
    ]);
  });
});

describe('options of saveAll()', () => {
  /** Page 1 has a field with a calculation script. */
  async function withFieldScript(): Promise<Uint8Array> {
    const doc = await loadPdf(await samplePdf({ pages: 2, fields: [{ name: 'total', page: 1 }] }));
    const script = doc.context.obj({ S: 'JavaScript', JS: PDFString.of('event.value = 1;') });
    doc
      .getForm()
      .getTextField('total')
      .acroField.dict.set(PDFName.of('AA'), doc.context.obj({ C: script }));
    return doc.save();
  }
  const parts = async (input: Uint8Array, options?: SaveAllOptions): Promise<Uint8Array[]> =>
    (await pdf(input).split({ every: 1 }).saveAll(options)).map((part) => part.bytes);
  const head = (bytes: Uint8Array): string => new TextDecoder().decode(bytes.subarray(0, 200));

  it('keeps the scripts of fields only when asked to', async () => {
    const input = await withFieldScript();
    const scripted = async (options?: SaveAllOptions): Promise<boolean[]> =>
      Promise.all(
        (await parts(input, options)).map(async (bytes) => (await pdf(bytes).info()).hasJavaScript),
      );
    expect(await scripted()).toEqual([false, false]);
    expect(await scripted({ keepJavaScript: true })).toEqual([true, false]);
  });

  it('linearizes every part, with the same bytes every time when deterministic', async () => {
    const input = await samplePdf({ pages: 2 });
    const options = { linearize: true, deterministic: true };
    const first = await parts(input, options);
    expect(first.map((bytes) => head(bytes).includes('/Linearized'))).toEqual([true, true]);
    expect(await parts(input, options)).toEqual(first);
    expect((await parts(input)).some((bytes) => head(bytes).includes('/Linearized'))).toBe(false);
  });

  it('refuses incremental, which makes no sense for new files', async () => {
    const error = await parts(await samplePdf(), { incremental: true } as never).catch(
      (e: unknown) => e,
    );
    expect(isPdfBastionError(error, 'INVALID_ARGUMENT')).toBe(true);
    expect((error as Error).message).toContain('incremental');
  });
});

describe('encrypted inputs', () => {
  it('needs the right password', async () => {
    const locked = await encryptedPdf({ userPassword: 'open', ownerPassword: 'owner' });
    expect(await rejection(pdf(locked).info())).toBe('PASSWORD_REQUIRED');
    expect(await rejection(pdf(locked, { password: 'nope' }).info())).toBe('WRONG_PASSWORD');
    const info = await pdf(locked, { password: 'open' }).info();
    expect(info.encryption).toEqual({ algorithm: 'aes-256', hasUserPassword: true });
  });

  it('never drops encryption silently', async () => {
    const locked = await encryptedPdf({ userPassword: 'open', ownerPassword: 'owner' });
    expect(await rejection(pdf(locked, { password: 'open' }).rotate({ degrees: 90 }).save())).toBe(
      'ENCRYPTION_CHOICE_REQUIRED',
    );
  });

  it('reads an encrypted file after steps: no PDF is given back', async () => {
    const locked = await encryptedPdf({ userPassword: 'open', ownerPassword: 'owner' });
    const opened = (): PdfPipeline => pdf(locked, { password: 'open' });
    const text = await opened().toText();
    expect(text.trim()).not.toBe('');
    expect(await opened().rotate({ degrees: 90 }).toText()).toBe(text);
    // Two engines: the document goes from one to the other through saved bytes.
    expect(await opened().repair().rotate({ degrees: 90 }).toText()).toBe(text);
    const [before] = await opened().toImages({ pages: [1] });
    const [after] = await opened()
      .rotate({ degrees: 90 })
      .toImages({ pages: [1] });
    expect([after?.width, after?.height]).toEqual([before?.height, before?.width]);
    const all = await opened().info();
    const first = await opened().extractPages([1]).info();
    expect([first.pageCount, first.encryption]).toEqual([1, all.encryption]);
    expect(await rejection(opened().split({ every: 1 }).saveAll())).toBe(
      'ENCRYPTION_CHOICE_REQUIRED',
    );
    expect(await rejection(pdf(locked).rotate({ degrees: 90 }).toText())).toBe('PASSWORD_REQUIRED');
  });

  it('reads merged files that only restrict changes, without their owner password', async () => {
    const restricted = await encryptedPdf({ ownerPassword: 'owner' });
    const merged = pdf(await samplePdf({ pages: 1 })).merge([restricted]);
    expect((await merged.toText()).length).toBeGreaterThan(0);
    expect(await rejection(merged.save())).toBe('PASSWORD_REQUIRED');
  });

  it('reports owner-only encryption without a user password', async () => {
    const locked = await encryptedPdf({ ownerPassword: 'owner' });
    expect((await pdf(locked).info()).encryption?.hasUserPassword).toBe(false);
  });
});

describe('runtime', () => {
  it('names the package that provides a missing operation', async () => {
    const error = await pdf(await samplePdf())
      .compress()
      .save()
      .catch((e: unknown) => e);
    expect(isPdfBastionError(error, 'UNSUPPORTED_OPERATION')).toBe(true);
    expect((error as Error).message).toContain('@pdfbastion/optimize');
    expect((error as Error).message).toContain('all-in-one');
    // Not in the all-in-one package.
    const ocr = (await pdf(await samplePdf())
      .ocr({ language: new Uint8Array() })
      .save()
      .catch((e: unknown) => e)) as Error;
    expect(ocr.message).toContain('@pdfbastion/ocr');
    expect(ocr.message).not.toContain('all-in-one');
  });

  it('rejects corrupt files', async () => {
    expect(await rejection(pdf(new TextEncoder().encode('not a pdf')).info())).toBe('CORRUPT_FILE');
  });

  it('reports monotonic progress up to 100', async () => {
    const events: Progress[] = [];
    await pdf(await samplePdf())
      .rotate({ degrees: 90 })
      .extractPages([1])
      .save({ onProgress: (p) => events.push(p) });
    const percents = events.map((e) => e.percent);
    expect(percents).toEqual([...percents].sort((a, b) => a - b));
    expect(percents.at(-1)).toBe(100);
    expect(events.filter((e) => e.stage === 'run').map((e) => e.op)).toEqual([
      'rotate',
      'extractPages',
    ]);
  });

  it('aborts', async () => {
    const controller = new AbortController();
    controller.abort();
    expect(await rejection(pdf(await samplePdf()).save({ signal: controller.signal }))).toBe(
      'ABORTED',
    );
  });

  it('enforces limits', async () => {
    const main = await samplePdf({ pages: 3 });
    configure({ limits: { maxPages: 4 } });
    expect(await rejection(pdf(main).duplicate({ pages: 'all' }).save())).toBe('LIMIT_EXCEEDED');
    configure({ limits: { maxPages: 100, maxInputBytes: 1024 } });
    expect(await rejection(pdf(main).save())).toBe('LIMIT_EXCEEDED');
  });

  it('validates arguments before reading anything', async () => {
    const neverRead = new ReadableStream<Uint8Array>({
      pull() {
        throw new Error('read');
      },
    });
    expect(
      await rejection(
        pdf(neverRead)
          .rotate({ degrees: 45 as never })
          .save(),
      ),
    ).toBe('INVALID_ARGUMENT');
  });
});

describe('recipes', () => {
  it('gives the same bytes as the pipeline it was built from', async () => {
    const main = await labelled(['p1', 'p2', 'p3']);
    const annex = await labelled(['a1']);
    const pipeline = pdf(main, { id: 'main' })
      .merge([{ input: annex, id: 'annex' }])
      .removePages([2])
      .rotate({ degrees: 90 })
      .setMetadata({ title: 'Recipe' });
    const direct = await pipeline.save({ deterministic: true });
    const recipe = JSON.parse(JSON.stringify(pipeline.toRecipe())) as ReturnType<
      typeof pipeline.toRecipe
    >;
    const result = await runRecipe(
      { ...recipe, output: { kind: 'pdf', options: { deterministic: true } } },
      { inputs: { main, annex } },
    );
    expect(result.kind).toBe('pdf');
    if (result.kind === 'pdf') expect(result.bytes).toEqual(direct);
  });

  it('resolves secrets at run time', async () => {
    const locked = await encryptedPdf({ userPassword: 'open', ownerPassword: 'owner' });
    const recipe = pdf(locked, { password: 'open' }).toRecipe();
    const run = (secrets: Record<string, string>): Promise<unknown> =>
      runRecipe(
        { ...recipe, output: { kind: 'info' } },
        { inputs: { 'input-1': locked }, secrets },
      );
    expect(await rejection(run({}))).toBe('INVALID_ARGUMENT');
    expect(await rejection(run({ 'input-1.password': 'open' }))).toBe('resolved');
  });

  it('rejects invalid recipes', async () => {
    const main = await samplePdf();
    const cases: unknown[] = [
      { version: 3, inputs: [{ id: 'a', kind: 'pdf' }], steps: [], output: { kind: 'pdf' } },
      { version: 2, inputs: [{ id: 'a', kind: 'pdf' }], steps: [], output: { kind: 'pdfs' } },
      {
        version: 2,
        inputs: [{ id: 'a', kind: 'pdf' }],
        steps: [{ op: 'merge', args: { inputs: [{ $input: 'missing' }] } }],
        output: { kind: 'pdf' },
      },
      {
        version: 2,
        inputs: [{ id: 'a', kind: 'pdf' }],
        steps: [
          { op: 'split', args: { every: 1 } },
          { op: 'rotate', args: { degrees: 90 } },
        ],
        output: { kind: 'pdfs' },
      },
    ];
    for (const recipe of cases) {
      expect(await rejection(runRecipe(recipe as never, { inputs: { a: main } }))).toBe(
        'INVALID_RECIPE',
      );
    }
  });
});
