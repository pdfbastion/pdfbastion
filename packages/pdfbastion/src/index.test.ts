/**
 * The all-in-one package registers the official plugins: their operations work without `use()`.
 */
import { loadPdf, samplePdf } from '@pdfbastion/test-utils';
import { describe, expect, it } from 'vitest';

import { formsPlugin, pdf } from './index.ts';

describe('pdfbastion', () => {
  it('exports the plugins', () => {
    expect(formsPlugin.name).toBe('@pdfbastion/forms');
  });

  it('runs the forms operations without use()', async () => {
    const out = await pdf(await samplePdf({ pages: 1, fields: [{ name: 'name', page: 1 }] }))
      .fillForm({ name: 'Ann' })
      .save();
    expect((await loadPdf(out)).getForm().getTextField('name').getText()).toBe('Ann');
  });
});
