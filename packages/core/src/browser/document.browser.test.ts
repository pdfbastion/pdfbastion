/**
 * Text, search, repair and `openDocument()` in real browsers, against the built package: each
 * document lives in a Web Worker of its own, started from `new URL('./worker.js', …)`.
 */
import { samplePdf } from '@pdfbastion/test-utils';
import { beforeAll, describe, expect, it } from 'vitest';

import type * as Core from '../index.ts';

let core: typeof Core;
const workers: string[] = [];

beforeAll(async () => {
  const NativeWorker = globalThis.Worker;
  globalThis.Worker = class extends NativeWorker {
    constructor(url: string | URL, options?: WorkerOptions) {
      super(url, options);
      workers.push(String(url));
    }
  };
  const entry = new URL('../../dist/index.js', import.meta.url).href;
  core = (await import(/* @vite-ignore */ entry)) as typeof Core;
});

describe('text and documents in the browser', () => {
  it('extracts text, plain and with positions', async () => {
    const input = await samplePdf({ pages: 2, size: [300, 200] });
    expect(await core.pdf(input).toText()).toBe('Page p1\fPage p2');
    const runs = await core.pdf(input).toText({ pages: [2], withPositions: true });
    expect(runs.map((run) => [run.page, run.text])).toEqual([[2, 'Page p2']]);
    expect(runs[0]?.area.width).toBeGreaterThan(0);
  });

  it('repairs a file whose cross-reference offset is wrong', async () => {
    const input = await samplePdf({ pages: 2 });
    const text = new TextDecoder('latin1').decode(input);
    const at = text.lastIndexOf('startxref');
    const broken = new Uint8Array([
      ...input.subarray(0, at),
      ...new TextEncoder().encode('startxref\n999999\n%%EOF\n'),
    ]);
    const out = await core.pdf(broken).repair().save();
    expect((await core.pdf(out).info()).pageCount).toBe(2);
  });

  it('opens a document in a worker of its own and reads it', async () => {
    const before = workers.length;
    const input = await samplePdf({
      pages: 3,
      bookmarks: [{ title: 'Two', page: 2 }],
      fields: [{ name: 'name', page: 1 }],
    });
    const doc = await core.openDocument(input);
    expect(workers.length).toBe(before + 1);
    expect(doc.pageCount).toBe(3);
    const page = await doc.getPage(2);
    expect(await page.text()).toBe('Page p2');
    const image = await page.render({ dpi: 36 });
    expect(image.mimeType).toBe('image/png');
    expect((await doc.search('page p3')).map((hit) => hit.page)).toEqual([3]);
    expect(await doc.bookmarks()).toEqual([{ title: 'Two', page: 2, children: [] }]);
    expect(await doc.formValues()).toEqual({ name: '' });
    expect(await doc.annotations({ pages: [1] })).toHaveLength(1);
    expect(await doc.attachments()).toEqual([]);
    expect((await doc.info()).pageCount).toBe(3);
    await doc.close();
    await expect(doc.info()).rejects.toMatchObject({ code: 'INVALID_ARGUMENT' });
  });

  it('opens documents on this thread when workers are off', async () => {
    core.configure({ workers: { enabled: false } });
    try {
      const before = workers.length;
      await using doc = await core.openDocument(await samplePdf({ pages: 1 }));
      expect(await (await doc.getPage(1)).text()).toBe('Page p1');
      expect(workers.length).toBe(before);
    } finally {
      core.configure({ workers: { enabled: true } });
    }
  });
});
