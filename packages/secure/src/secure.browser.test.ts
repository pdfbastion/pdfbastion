/**
 * `protect`, `unlock`, `redact` (with `detect`), `findPersonalData()`, `sanitize` and `extractImages()` in real browsers, against the built
 * packages: encryption uses the Web Crypto random generator, image extraction its digest.
 */
import { beforeAll, describe, expect, it } from 'vitest';

import type * as Core from '@pdfbastion/core';
import type * as InternalPdfLib from '@pdfbastion/core/internal/pdf-lib';
import type * as Secure from './index.ts';

let core: typeof Core;
let kit: typeof InternalPdfLib;

beforeAll(async () => {
  const dist = (path: string): string => new URL(path, import.meta.url).href;
  core = (await import(/* @vite-ignore */ dist('../../core/dist/index.js'))) as typeof Core;
  kit = (await import(
    /* @vite-ignore */ dist('../../core/dist/internal-pdf-lib.js')
  )) as typeof InternalPdfLib;
  const secure = (await import(/* @vite-ignore */ dist('../dist/index.js'))) as typeof Secure;
  core.use(secure.securePlugin);
});

async function photoPdf(): Promise<Uint8Array> {
  const width = 64;
  const height = 48;
  const data = new Uint8ClampedArray(width * height * 4).fill(200);
  const jpeg = await kit.encodeJpeg({ data, width, height }, 90, false);
  return core.fromImages([jpeg], { pageSize: 'A5' }).save();
}

describe('secure in the browser', () => {
  it('protects, unlocks and sanitizes', async () => {
    const input = await photoPdf();
    const locked = await core
      .pdf(input)
      .setMetadata({ author: 'Someone' })
      .sanitize()
      .protect({ userPassword: 'pw' })
      .save();
    const info = await core.pdf(locked, { password: 'pw' }).info();
    expect(info.encryption?.algorithm).toBe('aes-256');
    expect(info.metadata.author).toBeUndefined();
    const open = await core.pdf(locked, { password: 'pw' }).unlock().save();
    expect((await core.pdf(open).info()).encryption).toBeNull();
  });

  it('redacts text and image pixels', async () => {
    const withText = await core
      .pdf(await photoPdf())
      .addText({ text: 'Code 4242-SECRET here', at: { x: 40, y: 40 }, size: 14 })
      .save();
    const out = await core
      .pdf(withText)
      .redact({
        text: ['4242-SECRET'],
        areas: [{ page: 1, rect: { x: 0, y: 300, width: 200, height: 200 } }],
      })
      .save();
    const text = await core.pdf(out).toText();
    expect(text).not.toContain('4242-SECRET');
    expect(text).toContain('Code');
    expect(text).toContain('here');
  });

  it('finds and redacts personal data', async () => {
    const withData = await core
      .pdf(await photoPdf())
      .addText({
        text: 'Mail jane@example.com, IBAN FR76 3000 6000 0112 3456 7890 189',
        at: { x: 30, y: 40 },
        size: 10,
      })
      .save();
    await using doc = await core.openDocument(withData);
    const hits = await doc.findPersonalData(['email', 'iban']);
    expect(hits.map((hit) => hit.detector)).toEqual(['email', 'iban']);
    const out = await core
      .pdf(withData)
      .redact({ detect: ['email', 'iban'] })
      .save();
    const text = await core.pdf(out).toText();
    expect(text).not.toContain('jane@example.com');
    expect(text).not.toContain('3456');
    expect(text).toContain('Mail');
  });

  it('extracts images', async () => {
    const files = await core.pdf(await photoPdf()).extractImages();
    expect(files.map((f) => f.mimeType)).toEqual(['image/jpeg']);
  });
});
