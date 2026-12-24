/**
 * The `pdfbastion` package in real browsers, against the built package: plugin operations run in
 * its own pool worker, which bundlers start from `new URL('./worker.js', import.meta.url)`.
 */
import { describe, expect, it } from 'vitest';
import { commands } from 'vitest/browser';

import type * as InternalPdfLib from '@pdfbastion/core/internal/pdf-lib';
import type * as InternalWorker from '@pdfbastion/core/internal/worker';
import type * as All from './index.ts';

const dist = (path: string): string => new URL(path, import.meta.url).href;

describe('pdfbastion in the browser', () => {
  it('runs core and plugin operations together in its worker', async () => {
    const all = (await import(/* @vite-ignore */ dist('../dist/index.js'))) as typeof All;
    const kit = (await import(
      /* @vite-ignore */ dist('../../core/dist/internal-pdf-lib.js')
    )) as typeof InternalPdfLib;
    const pool = (await import(
      /* @vite-ignore */ dist('../../core/dist/internal-worker.js')
    )) as typeof InternalWorker;
    const data = new Uint8ClampedArray(64 * 48 * 4).fill(230);
    const jpeg = await kit.encodeJpeg({ data, width: 64, height: 48 }, 90, false);
    const blank = await all.fromImages([jpeg], { pageSize: 'A5' }).save();

    const out = await all
      .pdf(blank)
      .addText({ text: 'Mail jane@example.com', at: { x: 20, y: 20 }, size: 12 })
      .addAnnotations([{ type: 'note', page: 1, at: { x: 10, y: 10 }, text: 'Check' }])
      .redact({ detect: ['email'] })
      .save();
    expect((await pool.workerPoolStats())?.workers).toBeGreaterThan(0);
    const text = await all.pdf(out).toText();
    expect(text).toContain('Mail');
    expect(text).not.toContain('jane@example.com');
  });

  it('compares two files', async () => {
    const all = (await import(/* @vite-ignore */ dist('../dist/index.js'))) as typeof All;
    const base64 = await commands.readFile('test-corpus/simple.pdf', 'base64');
    const before = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
    const after = await all
      .pdf(before)
      .addText({ text: 'Draft', pages: [2], at: { x: 100, y: 300 } })
      .save();
    const { pages } = await all.compare(before, after);
    expect(pages.map(({ status }) => status)).toEqual(['same', 'changed', 'same']);
    expect(pages[1]?.textChanges).toEqual([{ type: 'insert', text: 'Draft' }]);
    expect(pages[1]?.image?.bytes.length).toBeGreaterThan(100);
  });

  // Each browser has its own WebCrypto: run every algorithm in it.
  it.each(['rsa', 'pss', 'ecdsa-p256', 'ecdsa-p384'])('checks a signature: %s', async (name) => {
    const all = (await import(/* @vite-ignore */ dist('../dist/index.js'))) as typeof All;
    // From the root of the repository.
    const base64 = await commands.readFile(`test-corpus/signed/${name}.pdf`, 'base64');
    const signed = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
    expect(await all.verifySignatures(signed)).toMatchObject([{ status: 'valid', intact: true }]);
  });

  it.each(['rsa', 'rsa-old', 'p256', 'p384', 'p521'])('signs with %s.p12', async (name) => {
    const all = (await import(/* @vite-ignore */ dist('../dist/index.js'))) as typeof All;
    const bytes = async (path: string): Promise<Uint8Array<ArrayBuffer>> =>
      Uint8Array.from(atob(await commands.readFile(path, 'base64')), (char) => char.charCodeAt(0));
    const signed = await all.addSignature(await bytes('test-corpus/simple.pdf'), {
      signer: { p12: await bytes(`test-corpus/signers/${name}.p12`), password: 'secret' },
      appearance: {
        signature: { text: 'Ann Smith' },
        page: 1,
        area: { x: 60, y: 80, width: 200, height: 50 },
      },
    });
    const trusted = [await bytes('test-corpus/signers/root.pem')];
    expect(await all.verifySignatures(signed, { trusted })).toMatchObject([
      { status: 'valid', trusted: true },
    ]);
  });

  it('makes a PDF from Markdown, in its worker', async () => {
    const all = (await import(/* @vite-ignore */ dist('../dist/index.js'))) as typeof All;
    const text = '# Title\n\n- **bold** item\n\n| A |\n|-|\n| cell |';
    const bytes = await all.fromMarkdown({ text }).pageNumbers({ format: 'page {page}' }).save();
    const out = await all.pdf(bytes).toText();
    for (const part of ['Title', 'bold item', 'cell', 'page 1']) expect(out).toContain(part);
    const lines = all.fromText(new File(['One line\nAnother line'], 'a.txt'));
    expect(await lines.toText()).toBe('One line\nAnother line');
  });

  it('makes a PDF from an SVG drawing, in its worker', async () => {
    const all = (await import(/* @vite-ignore */ dist('../dist/index.js'))) as typeof All;
    const text =
      '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"><rect width="50" height="50" fill="red"/><text x="60" y="40">Drawn</text></svg>';
    expect(await all.fromSVG({ text }).toText()).toBe('Drawn');
  });
});
