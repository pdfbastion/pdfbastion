/**
 * `compare()` on documents made here, through workers and engines.
 */
import { PDFDocument, rgb, StandardFonts } from '@cantoo/pdf-lib';
import { configure, pdf } from '@pdfbastion/core';
import { encryptedPdf, samplePdf } from '@pdfbastion/test-utils';
import { describe, expect, it, vi } from 'vitest';

import { compare } from './index.ts';

/** One page per list of lines. */
async function doc(
  pages: readonly (readonly string[])[],
  draw?: (page: ReturnType<PDFDocument['addPage']>) => void,
  size: [number, number] = [400, 300],
): Promise<Uint8Array> {
  const file = await PDFDocument.create({ updateMetadata: false });
  const font = await file.embedFont(StandardFonts.Helvetica);
  for (const lines of pages) {
    const page = file.addPage(size);
    for (const [i, line] of lines.entries()) {
      page.drawText(line, { x: 40, y: size[1] - 50 - i * 40, size: 16, font });
    }
    draw?.(page);
  }
  return file.save();
}

const CONTRACT = ['Contract for services', 'The price is 100 euros', 'Paid on delivery'];
const CHANGED = ['Contract for services', 'The price is 900 euros', 'Paid on delivery'];

// Each call starts two workers that load PDFium: slow on CI runners.
describe('compare', { timeout: 30_000 }, () => {
  it('finds no difference between a file and its rewritten copy', async () => {
    const a = await samplePdf({ pages: 3, fields: [{ name: 'name', page: 1 }] });
    const b = await pdf(a).setMetadata({ title: 'Other title' }).save();
    expect(await compare(a, b)).toEqual({
      identical: true,
      pages: [1, 2, 3].map((page) => ({
        a: page,
        b: page,
        status: 'same',
        visualDiff: 0,
        regions: [],
        textChanges: [],
      })),
    });
  });

  it('shows what changed on a page, and where', async () => {
    const { identical, pages } = await compare(await doc([CONTRACT]), await doc([CHANGED]));
    expect(identical).toBe(false);
    expect(pages).toHaveLength(1);
    const [page] = pages;
    expect(page).toMatchObject({
      a: 1,
      b: 1,
      status: 'changed',
      textChanges: [
        { type: 'delete', text: '100' },
        { type: 'insert', text: '900' },
      ],
      image: { name: 'page-1.png', mimeType: 'image/png' },
    });
    expect(page?.visualDiff).toBeGreaterThan(0);
    expect(page?.visualDiff).toBeLessThan(0.002);
    // "100" is drawn at x ≈ 40 + 85, on the line whose baseline is 90 points from the top.
    expect(page?.regions).toHaveLength(1);
    const [region] = page?.regions ?? [];
    expect(region?.x).toBeGreaterThan(115);
    expect((region?.x ?? 0) + (region?.width ?? 0)).toBeLessThan(160);
    expect(region?.y).toBeGreaterThan(74);
    expect((region?.y ?? 0) + (region?.height ?? 0)).toBeLessThan(92);
    expect([...(page?.image?.bytes.subarray(1, 4) ?? [])]).toEqual([0x50, 0x4e, 0x47]);
  });

  it('gives regions in points, whatever the resolution', async () => {
    const square = (x: number) => (page: ReturnType<PDFDocument['addPage']>) => {
      page.drawRectangle({ x, y: 100, width: 50, height: 30, color: rgb(0, 0, 0) });
    };
    const [a, b] = [await doc([[]]), await doc([[]], square(200))];
    for (const dpi of [72, 144, 200]) {
      const { pages } = await compare(a, b, { dpi });
      const [region] = pages[0]?.regions ?? [];
      expect(region?.x).toBeCloseTo(200, -0.5);
      expect(region?.y).toBeCloseTo(170, -0.5);
      expect(region?.width).toBeCloseTo(50, -0.5);
      expect(region?.height).toBeCloseTo(30, -0.5);
      expect(pages[0]?.visualDiff).toBeCloseTo(1500 / 120_000, 2);
    }
  });

  it('separates changes that are far apart', async () => {
    const b = ['Contract for services', 'The price is 900 euros', 'Paid on Friday'];
    const { pages } = await compare(await doc([CONTRACT]), await doc([b]));
    expect(pages[0]?.regions).toHaveLength(2);
  });

  it('ignores colors closer than the threshold', async () => {
    const fill = (value: number) => (page: ReturnType<PDFDocument['addPage']>) => {
      page.drawRectangle({ x: 0, y: 0, width: 400, height: 300, color: rgb(value, value, value) });
    };
    const [a, b] = [await doc([[]], fill(0.5)), await doc([[]], fill(0.55))];
    expect((await compare(a, b)).identical).toBe(true);
    const strict = await compare(a, b, { threshold: 0 });
    expect(strict.pages[0]).toMatchObject({ status: 'changed', visualDiff: 1 });
  });

  it('reports added and removed pages, and compares the others', async () => {
    const annex = ['Annex with the list of products', 'Nothing in common here'];
    const short = await doc([CONTRACT, ['Signatures of both parties']]);
    const long = await doc([CHANGED, annex, ['Signatures of both parties']]);
    const added = await compare(short, long);
    expect(added.pages.map(({ a, b, status }) => [a, b, status])).toEqual([
      [1, 1, 'changed'],
      [undefined, 2, 'added'],
      [2, 3, 'same'],
    ]);
    const removed = await compare(long, short, { modes: ['visual'] });
    expect(removed.pages.map(({ a, b, status }) => [a, b, status])).toEqual([
      [1, 1, 'changed'],
      [2, undefined, 'removed'],
      [3, 2, 'same'],
    ]);
  });

  it('compares only the pages asked for', async () => {
    const a = await doc([CONTRACT, ['Second page'], ['Third page']]);
    const b = await doc([CHANGED, ['Second page'], ['Third sheet']]);
    const { pages } = await compare(a, b, { pages: '2-3' });
    expect(pages.map(({ b: page, status }) => [page, status])).toEqual([
      [2, 'same'],
      [3, 'changed'],
    ]);
    await expect(compare(a, b, { pages: [4] })).rejects.toMatchObject({
      code: 'PAGE_OUT_OF_RANGE',
    });
  });

  it('reports a page whose size changed', async () => {
    const { pages } = await compare(
      await doc([CONTRACT]),
      await doc([CONTRACT], undefined, [400, 350]),
      { modes: ['visual'] },
    );
    expect(pages[0]?.status).toBe('changed');
    expect(pages[0]?.visualDiff).toBeGreaterThan(50 / 350);
  });

  it('limits itself to the modes asked for', async () => {
    const [a, b] = [await doc([CONTRACT]), await doc([CHANGED])];
    const text = (await compare(a, b, { modes: ['text'] })).pages[0];
    expect(Object.keys(text ?? {}).sort()).toEqual(['a', 'b', 'status', 'textChanges']);
    const visual = (await compare(a, b, { modes: ['visual'], images: false })).pages[0];
    expect(Object.keys(visual ?? {}).sort()).toEqual(['a', 'b', 'regions', 'status', 'visualDiff']);
  });

  it('opens encrypted files, and says which password is missing', async () => {
    const locked = await encryptedPdf(
      { userPassword: 'user', ownerPassword: 'owner' },
      { pages: 1 },
    );
    const open = await samplePdf({ pages: 1 });
    expect((await compare(open, { input: locked, password: 'user' })).identical).toBe(true);
    await expect(compare(open, locked)).rejects.toMatchObject({
      code: 'PASSWORD_REQUIRED',
      message: expect.stringContaining('The second document') as string,
      details: { document: 'second' },
    });
    await expect(compare({ input: locked, password: 'no' }, open)).rejects.toMatchObject({
      code: 'WRONG_PASSWORD',
      details: { document: 'first' },
    });
  });

  it('gives the same result without workers', async () => {
    const [a, b] = [await doc([CONTRACT]), await doc([CHANGED])];
    const expected = await compare(a, b);
    configure({ workers: { enabled: false } });
    try {
      expect(await compare(a, b)).toEqual(expected);
    } finally {
      configure({ workers: { enabled: true } });
    }
  });

  it('refuses invalid options', async () => {
    const a = await samplePdf({ pages: 1 });
    for (const options of [
      { dpi: 0 },
      { dpi: Number.NaN },
      { threshold: 1.5 },
      { modes: [] },
      { modes: ['sound'] as never },
    ]) {
      await expect(compare(a, a, options)).rejects.toMatchObject({ code: 'INVALID_ARGUMENT' });
    }
  });

  it('reports progress and stops when aborted', async () => {
    const a = await samplePdf({ pages: 3 });
    const onProgress = vi.fn<(progress: { readonly percent: number }) => void>();
    await compare(a, a, { onProgress });
    const percents = onProgress.mock.calls.map(([{ percent }]) => percent);
    expect(percents.at(-1)).toBe(100);
    expect(percents).toEqual([...percents].sort((p, q) => p - q));

    const controller = new AbortController();
    const running = compare(a, a, {
      signal: controller.signal,
      onProgress: ({ percent }) => {
        if (percent > 20) controller.abort();
      },
    });
    await expect(running).rejects.toMatchObject({ code: 'ABORTED' });
  });
});
