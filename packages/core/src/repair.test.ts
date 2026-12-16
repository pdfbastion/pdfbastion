import { PDFName, PDFString } from '@cantoo/pdf-lib';
import { encryptedPdf, loadPdf, samplePdf } from '@pdfbastion/test-utils';
import { describe, expect, it } from 'vitest';

import { openDocument } from './document.ts';
import { isPdfBastionError, type ErrorCode } from './errors.ts';
import { pdf } from './pipeline.ts';

/** Without object streams, as most files that get cut: objects one after the other, then the table. */
async function plainPdf(pages: number): Promise<Uint8Array> {
  const doc = await loadPdf(
    await samplePdf({ pages, title: 'Report', bookmarks: [{ title: 'Start', page: 1 }] }),
  );
  return doc.save({ useObjectStreams: false });
}

const latin1 = (bytes: Uint8Array): string => new TextDecoder('latin1').decode(bytes);

/** The file up to the first byte of `marker`, or of its last occurrence. */
function cutBefore(bytes: Uint8Array, marker: string, last = false): Uint8Array {
  const text = latin1(bytes);
  const at = last ? text.lastIndexOf(marker) : text.indexOf(marker);
  expect(at).toBeGreaterThan(0);
  return bytes.slice(0, at);
}

async function repair(input: Uint8Array): Promise<{ bytes: Uint8Array; warnings: string[] }> {
  const warnings: string[] = [];
  const bytes = await pdf(input)
    .repair()
    .save({ onWarning: ({ code, message }) => warnings.push(`${code}: ${message}`) });
  return { bytes, warnings };
}

async function failure(promise: Promise<unknown>): Promise<ErrorCode | undefined> {
  const error = await promise.then(
    () => undefined,
    (e: unknown) => e,
  );
  return isPdfBastionError(error) ? error.code : undefined;
}

describe('repair of a file cut before its end', () => {
  it('reads every page when only the table and the trailer are lost', async () => {
    const { bytes, warnings } = await repair(cutBefore(await plainPdf(3), '\nxref'));
    expect(await pdf(bytes).toText()).toBe('Page p1\fPage p2\fPage p3');
    expect(warnings).toEqual([expect.stringContaining('REPAIR_INCOMPLETE: ')]);
    await using doc = await openDocument(bytes);
    expect((await doc.bookmarks()).map(({ title }) => title)).toEqual(['Start']);
  });

  it('reads a file cut in the middle of its trailer', async () => {
    const input = await plainPdf(2);
    const trailer = latin1(input).lastIndexOf('/Root');
    const { bytes } = await repair(input.slice(0, trailer + 3));
    expect((await pdf(bytes).info()).pageCount).toBe(2);
  });

  it('keeps the pages that are left, and tells how many are lost', async () => {
    const input = await plainPdf(40);
    const { bytes, warnings } = await repair(input.slice(0, Math.floor(input.length / 2)));
    const { pageCount } = await pdf(bytes).info();
    expect(pageCount).toBeGreaterThan(5);
    expect(pageCount).toBeLessThan(40);
    expect(warnings[0]).toContain(`${pageCount} of its 40 pages`);
    // Both engines agree on the pages: the page tree has no hole.
    expect(await pdf(bytes).toImages({ dpi: 10 })).toHaveLength(pageCount);
  });

  it('lets other steps follow, and reads without saving', async () => {
    const input = cutBefore(await plainPdf(3), '\nxref');
    expect(await pdf(input).repair().extractPages([2]).toText()).toBe('Page p2');
  });

  it('gives no warning for a whole file, nor for one PDFium repairs', async () => {
    const input = await plainPdf(2);
    const wrong = Uint8Array.from(latin1(input).replace(/startxref\s+\d+/, 'startxref\n7'), (c) =>
      c.charCodeAt(0),
    );
    expect((await repair(input)).warnings).toEqual([]);
    expect((await repair(wrong)).warnings).toEqual([]);
  });

  it('still removes the JavaScript', async () => {
    const doc = await loadPdf(await plainPdf(1));
    doc.catalog.set(
      PDFName.of('OpenAction'),
      doc.context.obj({ S: 'JavaScript', JS: PDFString.of('app.alert(1)') }),
    );
    const input = cutBefore(await doc.save({ useObjectStreams: false }), '\nxref');
    const { bytes, warnings } = await repair(input);
    expect((await pdf(bytes).info()).hasJavaScript).toBe(false);
    expect(warnings.map((w) => w.split(':')[0])).toEqual([
      'REPAIR_INCOMPLETE',
      'JAVASCRIPT_REMOVED',
    ]);
  });

  it('refuses what is not a PDF, or has no page left', async () => {
    const input = await plainPdf(2);
    expect(await failure(pdf(new Uint8Array(500)).repair().save())).toBe('CORRUPT_FILE');
    for (const length of [0, 20, 100, 300, 600]) {
      expect(await failure(pdf(input.slice(0, length)).repair().save()), `${length}`).toBe(
        'CORRUPT_FILE',
      );
    }
  });

  it('never gives the pages of an encrypted file it cannot decrypt, wherever the cut is', async () => {
    const files = [
      await encryptedPdf({ userPassword: 'open', ownerPassword: 'owner' }, { pages: 3 }),
      await encryptedPdf({ ownerPassword: 'owner' }, { pages: 3 }),
    ];
    for (const input of files) {
      for (let part = 1; part < 20; part += 1) {
        const cut = input.slice(0, Math.floor((input.length * part) / 20));
        for (const options of [{}, { password: 'owner' }]) {
          expect(await failure(pdf(cut, options).repair().save()), `${part}/20`).toBe(
            'CORRUPT_FILE',
          );
        }
      }
    }
  });

  it('leaves the error as it is without repair()', async () => {
    const input = cutBefore(await plainPdf(1), '\nxref');
    expect(await failure(pdf(input).toText())).toBe('CORRUPT_FILE');
  });
});

describe('repair of a file cut before its list of pages', () => {
  const PAGES = 4;
  const content = (page: number): string => `BT /F1 12 Tf 20 100 Td (Page ${page}) Tj ET`;
  const stream = (data: string): string => `<</Length ${data.length}>>\nstream\n${data}\nendstream`;
  const FONT = '<</Font<</F1<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>>>>>';

  /** A file cut after these objects. Pages have the numbers 10, 20, 30…, their content 11, 21… */
  function cutFile(objects: readonly (readonly [number, string])[]): Uint8Array {
    const body = objects.map(([number, object]) => `${number} 0 obj\n${object}\nendobj\n`).join('');
    return Uint8Array.from(`%PDF-1.4\n${body}999 0 obj\n<</Type`, (c) => c.charCodeAt(0));
  }

  function page(
    number: number,
    { parent = 1, at = number * 10, box = '/MediaBox[0 0 200 200]', data = content(number) } = {},
  ): [number, string][] {
    return [
      [at, `<</Type/Page/Parent ${parent} 0 R${box}/Resources${FONT}/Contents ${at + 1} 0 R>>`],
      [at + 1, stream(data)],
    ];
  }

  const pages = (options?: Parameters<typeof page>[1]): [number, string][] =>
    Array.from({ length: PAGES }, (_, i) => page(i + 1, options)).flat();
  const ALL = 'Page 1\fPage 2\fPage 3\fPage 4';

  it('finds the pages when the catalog and the list are lost', async () => {
    const { bytes, warnings } = await repair(cutFile(pages()));
    expect(await pdf(bytes).toText()).toBe(ALL);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('4 page(s) could be read. Others');
    expect(warnings[0]).toContain('check their order');
  });

  it('does not claim that a single page is all there was', async () => {
    const { warnings } = await repair(cutFile(page(1)));
    expect(warnings[0]).toContain('1 page(s) could be read. Others');
    expect(warnings[0]).not.toContain('order');
  });

  it('finds them when only one of the two is lost', async () => {
    const catalog: [number, string] = [2, '<</Type/Catalog/Pages 1 0 R/Lang(fr)>>'];
    const withCatalog = await repair(cutFile([catalog, ...pages()]));
    expect(await pdf(withCatalog.bytes).toText()).toBe(ALL);
    expect(
      latin1(await (await loadPdf(withCatalog.bytes)).save({ useObjectStreams: false })),
    ).toMatch(/\/Lang/);

    // The list says the order: it is not a guess.
    const list: [number, string] = [1, '<</Type/Pages/Count 4/Kids[40 0 R 10 0 R 30 0 R 20 0 R]>>'];
    const withList = await repair(cutFile([list, ...pages()]));
    expect(await pdf(withList.bytes).toText()).toBe('Page 4\fPage 1\fPage 3\fPage 2');
    expect(withList.warnings[0]).not.toContain('order');
  });

  it('puts the pages of a lost part of the list in its place', async () => {
    const { bytes, warnings } = await repair(
      cutFile([
        [2, '<</Type/Catalog/Pages 1 0 R>>'],
        [1, '<</Type/Pages/Count 5/Kids[6 0 R 7 0 R]>>'],
        [7, '<</Type/Pages/Parent 1 0 R/Count 2/Kids[10 0 R 20 0 R]>>'],
        ...page(1, { parent: 7 }),
        ...page(2, { parent: 7 }),
        ...page(3, { parent: 6 }),
        ...page(4, { parent: 6 }),
      ]),
    );
    expect(await pdf(bytes).toText()).toBe('Page 3\fPage 4\fPage 1\fPage 2');
    expect(warnings[0]).toContain('4 of its 5 pages');
    expect(warnings[0]).toContain('check their order');
    expect(await pdf(bytes).toImages({ dpi: 10 })).toHaveLength(4);
  });

  it('starts with the first page of a linearized file, and knows how many it had', async () => {
    const { bytes, warnings } = await repair(
      cutFile([
        [50, '<</Linearized 1/L 9000/H[500 100]/O 60/E 900/N 12/T 8000>>'],
        ...page(1, { at: 60 }),
        ...page(2, { at: 10 }),
        ...page(3, { at: 20 }),
      ]),
    );
    expect(await pdf(bytes).toText()).toBe('Page 1\fPage 2\fPage 3');
    expect(warnings[0]).toContain('3 of its 12 pages');
  });

  it('leaves out a page that the list no longer had', async () => {
    const { bytes } = await repair(
      cutFile([[1, '<</Type/Pages/Count 2/Kids[10 0 R 30 0 R]>>'], ...pages()]),
    );
    expect(await pdf(bytes).toText()).toBe('Page 1\fPage 3');
  });

  it('gives a size to the pages that had that of the list', async () => {
    const { bytes } = await repair(cutFile(pages({ box: '' })));
    const { pages: sizes } = await pdf(bytes).info();
    expect(sizes.map(({ width, height }) => [width, height])).toEqual(
      Array(PAGES).fill([612, 842]),
    );
  });

  it('refuses pages whose content is encrypted', async () => {
    // What says that the file is encrypted is lost with the rest.
    const noise = Array.from({ length: 400 }, (_, i) =>
      String.fromCharCode((i * 151 + 89 * (i % 7)) % 256),
    ).join('');
    expect(
      await failure(
        pdf(cutFile(pages({ data: noise })))
          .repair()
          .save(),
      ),
    ).toBe('CORRUPT_FILE');
  });
});

describe('a file whose list of pages is damaged, but that PDFium opens', () => {
  /** Two pages; `from` is replaced by text of the same length, so nothing moves. */
  async function damaged(from: RegExp, to: (found: string) => string): Promise<Uint8Array> {
    const text = latin1(await plainPdf(2));
    const found = from.exec(text)?.[0] ?? '';
    expect(found).not.toBe('');
    expect(to(found)).toHaveLength(found.length);
    const bytes = await plainPdf(2);
    const at = text.indexOf(found);
    bytes.set(new TextEncoder().encode(to(found)), at);
    return bytes;
  }
  const CASES = {
    'the catalog points to nothing': [
      /\/Pages \d+ 0 R/,
      (s: string) => s.replace(/\d/g, '9'),
      false,
    ],
    'its root has no list': [/\/Kids/, () => '/Kidz', true],
    'its root is not one': [/\/Type \/Pages/, () => '/Type /Pagez', true],
  } as const;

  it.each(Object.entries(CASES))('says that it is damaged: %s', async (_, [from, to]) => {
    const input = await damaged(from, to);
    expect(await failure(pdf(input).rotate({ degrees: 90 }).save())).toBe('CORRUPT_FILE');
    expect(await failure(pdf(input).info())).toBe('CORRUPT_FILE');
    await using doc = await openDocument(input);
    expect(await failure(doc.info())).toBe('CORRUPT_FILE');
    expect(await failure(doc.pageLabels())).toBe('CORRUPT_FILE');
    expect(await failure(doc.bookmarks())).toBe('CORRUPT_FILE');
    expect(await doc.attachments()).toEqual([]);
  });

  it.each(Object.entries(CASES))('repairs it: %s', async (_, [from, to, guessed]) => {
    const { bytes, warnings } = await repair(await damaged(from, to));
    expect(await pdf(bytes).toText()).toBe(await pdf(await plainPdf(2)).toText());
    expect((await pdf(bytes).info()).pageCount).toBe(2);
    expect(warnings.map((w) => w.split(':')[0])).toEqual(['REPAIR_INCOMPLETE']);
    // The order is a guess, unless the list itself is whole.
    expect(warnings[0]?.includes('check their order')).toBe(guessed);
  });
});
