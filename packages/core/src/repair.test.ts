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
