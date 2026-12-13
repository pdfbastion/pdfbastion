/**
 * Content operations in a real browser, against the built package (`dist/`): fonts are embedded
 * through `@cantoo/fontkit`, loaded lazily inside the worker.
 */
import { loadPdf, pageContent, samplePdf, shownText, testFont } from '@pdfbastion/test-utils';
import { beforeAll, describe, expect, it } from 'vitest';

import type * as Core from '../index.ts';

let core: typeof Core;

beforeAll(async () => {
  const entry = new URL('../../dist/index.js', import.meta.url).href;
  core = (await import(/* @vite-ignore */ entry)) as typeof Core;
});

describe('content operations in the browser', () => {
  it('draw text with a standard font and with an embedded font file', async () => {
    const out = await core
      .pdf(await samplePdf({ pages: 1 }))
      .addText({ text: 'Hello', at: { x: 36, y: 36 } })
      .addText({ text: 'ABΩ', at: { x: 36, y: 72 }, font: { file: testFont('ABΩ') } })
      .watermark({ text: 'DRAFT', behind: true })
      .save();
    // The embedded font's text is shown as glyph ids, after these three.
    expect(shownText(await pageContent(out, 1)).slice(0, 3)).toEqual(['DRAFT', 'Page p1', 'Hello']);
    const objects = (await loadPdf(out)).context
      .enumerateIndirectObjects()
      .map(([, object]) => object.toString());
    expect(objects.filter((text) => text.includes('/FontFile2'))).toHaveLength(1);
  });

  it('crop, resize and link a page', async () => {
    const out = await core
      .pdf(await samplePdf({ pages: 1 }))
      .crop({ margins: 20 })
      .resize({ size: { width: 300, height: 400 } })
      .addLink({ page: 1, area: { x: 10, y: 10, width: 50, height: 10 }, to: { page: 1 } })
      .save();
    const [page] = await core.pdf(out).toImages({ dpi: 72 });
    expect([page?.width, page?.height]).toEqual([300, 400]);
    const doc = await core.openDocument(out);
    expect(await doc.annotations.list()).toMatchObject([{ type: 'link', page: 1 }]);
    await doc.close();
  });
});
