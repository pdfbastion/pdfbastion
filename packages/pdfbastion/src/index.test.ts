/**
 * The all-in-one package registers the official plugins: their operations work without `use()`.
 */
import { loadPdf, samplePdf } from '@pdfbastion/test-utils';
import { shutdownWorkerPool, workerPoolStats } from '@pdfbastion/core/internal/worker';
import { afterAll, describe, expect, it } from 'vitest';

import {
  annotatePlugin,
  configure,
  formsPlugin,
  optimizePlugin,
  pdf,
  securePlugin,
} from './index.ts';

afterAll(async () => {
  await shutdownWorkerPool();
});

describe('pdfbastion', () => {
  it('exports the plugins', () => {
    expect(formsPlugin.name).toBe('@pdfbastion/forms');
    expect(annotatePlugin.name).toBe('@pdfbastion/annotate');
    expect(optimizePlugin.name).toBe('@pdfbastion/optimize');
    expect(securePlugin.name).toBe('@pdfbastion/secure');
  });

  it('runs protect and sanitize without use()', async () => {
    const out = await pdf(await samplePdf({ pages: 1, javascript: true }))
      .sanitize()
      .protect({ userPassword: 'secret' })
      .save({ keepJavaScript: true });
    const info = await pdf(out, { password: 'secret' }).info();
    expect(info.encryption?.algorithm).toBe('aes-256');
    expect(info.hasJavaScript).toBe(false);
  });

  it('runs the forms operations without use()', async () => {
    const out = await pdf(await samplePdf({ pages: 1, fields: [{ name: 'name', page: 1 }] }))
      .fillForm({ name: 'Ann' })
      .save();
    expect((await loadPdf(out)).getForm().getTextField('name').getText()).toBe('Ann');
  });

  it('runs the annotate operations without use()', async () => {
    const out = await pdf(await samplePdf({ pages: 1 }))
      .addAnnotations([{ type: 'note', page: 1, at: { x: 10, y: 10 }, text: 'Check' }])
      .save();
    expect((await loadPdf(out)).getPage(0).node.Annots()?.size()).toBe(1);
  });

  it('runs compress without use()', async () => {
    const out = await pdf(await samplePdf({ pages: 2 }))
      .compress()
      .save();
    expect((await loadPdf(out)).getPageCount()).toBe(2);
  });

  it('runs plugin operations in its own workers, mixed with core operations', async () => {
    await shutdownWorkerPool();
    const form = await samplePdf({ pages: 2, fields: [{ name: 'name', page: 1 }] });
    const out = await pdf(form)
      .rotate({ degrees: 90, pages: [2] })
      .fillForm({ name: 'Ann' })
      .addAnnotations([{ type: 'note', page: 1, at: { x: 10, y: 10 }, text: 'Check' }])
      .redact({ text: ['p2'] })
      .compress()
      .save();
    expect(await workerPoolStats()).toEqual({ workers: 1, busy: 0, queued: 0 });
    const doc = await loadPdf(out);
    expect(doc.getForm().getTextField('name').getText()).toBe('Ann');
    expect(doc.getPage(1).getRotation().angle).toBe(90);
    expect(await pdf(out).toText()).not.toContain('p2');
  });

  it('runs inline when workers are disabled', async () => {
    await shutdownWorkerPool();
    configure({ workers: { enabled: false } });
    try {
      await pdf(await samplePdf({ pages: 1 }))
        .compress()
        .save();
      expect(await workerPoolStats()).toBeUndefined();
    } finally {
      configure({ workers: { enabled: true } });
    }
  });
});
