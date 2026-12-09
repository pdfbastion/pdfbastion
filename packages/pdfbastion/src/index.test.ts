/**
 * The all-in-one package registers the official plugins: their operations work without `use()`.
 */
import { loadPdf, samplePdf } from '@pdfbastion/test-utils';
import { describe, expect, it } from 'vitest';

import { annotatePlugin, formsPlugin, optimizePlugin, pdf } from './index.ts';

describe('pdfbastion', () => {
  it('exports the plugins', () => {
    expect(formsPlugin.name).toBe('@pdfbastion/forms');
    expect(annotatePlugin.name).toBe('@pdfbastion/annotate');
    expect(optimizePlugin.name).toBe('@pdfbastion/optimize');
  });

  it('runs the forms operations without use()', async () => {
    const out = await pdf(await samplePdf({ pages: 1, fields: [{ name: 'name', page: 1 }] }))
      .fillForm({ name: 'Ann' })
      .save();
    expect((await loadPdf(out)).getForm().getTextField('name').getText()).toBe('Ann');
  });

  it('runs the annotate operations without use()', async () => {
    const out = await pdf(await samplePdf({ pages: 1 }))
      .addAnnotation({ type: 'note', page: 1, at: { x: 10, y: 10 }, text: 'Check' })
      .save();
    expect((await loadPdf(out)).getPage(0).node.Annots()?.size()).toBe(1);
  });

  it('runs compress without use()', async () => {
    const out = await pdf(await samplePdf({ pages: 2 }))
      .compress()
      .save();
    expect((await loadPdf(out)).getPageCount()).toBe(2);
  });
});
