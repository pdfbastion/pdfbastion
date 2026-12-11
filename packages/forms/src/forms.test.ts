/**
 * The forms plugin through the public pipeline: fillForm, flattenForm and signVisual.
 */
import { PDFDict, PDFName, PDFString } from '@cantoo/pdf-lib';
import {
  type FormValues,
  isPdfBastionError,
  openDocument,
  pdf,
  type PdfBastionError,
  type PdfBastionWarning,
  use,
} from '@pdfbastion/core';
import { corpusUrl, loadPdf, pageContent, samplePdf, shownText } from '@pdfbastion/test-utils';
import { beforeAll, describe, expect, it } from 'vitest';

import { formsPlugin } from './index.ts';

// This package has no Node typings: the Node API used here is typed by hand.
const fsModule = 'node:fs/promises';
const fs = (await import(fsModule)) as { readFile: (url: URL) => Promise<Uint8Array> };

beforeAll(() => {
  use(formsPlugin);
});

const formFields = (): Promise<Uint8Array> => fs.readFile(corpusUrl('form-fields.pdf'));

async function rejection(promise: Promise<unknown>): Promise<PdfBastionError> {
  try {
    await promise;
  } catch (error) {
    if (isPdfBastionError(error)) return error;
    throw error;
  }
  throw new Error('Expected a rejection');
}

describe('fillForm', () => {
  it('fills every field type', async () => {
    const out = await pdf(await formFields())
      .fillForm({
        name: 'Zoé Martin',
        code: '12345',
        notes: 'First line\nSecond line',
        agree: true,
        size: 'M',
        country: 'DE',
        languages: ['fr', 'de'],
      })
      .save();
    const form = (await loadPdf(out)).getForm();
    expect(form.getTextField('name').getText()).toBe('Zoé Martin');
    expect(form.getTextField('code').getText()).toBe('12345');
    expect(form.getTextField('notes').getText()).toBe('First line\nSecond line');
    expect(form.getCheckBox('agree').isChecked()).toBe(true);
    expect(form.getRadioGroup('size').getSelected()).toBe('M');
    expect(form.getDropdown('country').getSelected()).toEqual(['DE']);
    expect(form.getOptionList('languages').getSelected()).toEqual(['fr', 'de']);
    // The appearances were drawn: viewers show the values without regenerating them.
    expect(form.getFields().some((field) => field.needsAppearancesUpdate())).toBe(false);
  });

  it('unchecks and clears', async () => {
    const filled = await pdf(await formFields())
      .fillForm({ agree: true, languages: ['en'] })
      .save();
    const out = await pdf(filled).fillForm({ agree: false, languages: [] }).save();
    const form = (await loadPdf(out)).getForm();
    expect(form.getCheckBox('agree').isChecked()).toBe(false);
    expect(form.getOptionList('languages').getSelected()).toEqual([]);
  });

  it('names an unknown field and lists the existing ones', async () => {
    const error = await rejection(
      pdf(await formFields())
        .fillForm({ nmae: 'x' })
        .save(),
    );
    expect(error.code).toBe('FORM_FIELD_NOT_FOUND');
    expect(error.details).toMatchObject({ field: 'nmae' });
    expect(error.details?.['fields']).toContain('name');
  });

  it('skips unknown fields with ignoreUnknownFields', async () => {
    const out = await pdf(await formFields())
      .fillForm({ nmae: 'x', name: 'Ann' }, { ignoreUnknownFields: true })
      .save();
    expect((await loadPdf(out)).getForm().getTextField('name').getText()).toBe('Ann');
  });

  it.each([
    ['a text field given a boolean', { name: true }, 'a text field takes a string'],
    ['a checkbox given a string', { agree: 'yes' }, 'a checkbox takes true or false'],
    ['a radio option that does not exist', { size: 'XL' }, '"XL" is not one of its options'],
    ['a dropdown option that does not exist', { country: 'IT' }, '"IT" is not one of its options'],
    ['two options in a single-choice field', { country: ['FR', 'DE'] }, 'only one option'],
    ['text over the maximum length', { code: '123456' }, '5 characters'],
    ['a character outside Latin-1', { name: 'Ωmega' }, '"Ω" cannot be written'],
  ])('refuses %s', async (_, values, message) => {
    const error = await rejection(
      pdf(await formFields())
        .fillForm(values)
        .save(),
    );
    expect(error.code).toBe('INVALID_ARGUMENT');
    expect(error.message).toContain(message);
  });

  it('flattens after filling with flatten: true', async () => {
    const out = await pdf(await formFields())
      .fillForm({ name: 'Ann' }, { flatten: true })
      .save();
    expect((await loadPdf(out)).getForm().getFields()).toEqual([]);
  });

  it('removes XFA data, with a warning', async () => {
    const doc = await loadPdf(await formFields());
    const acroForm = doc.catalog.lookup(PDFName.of('AcroForm'), PDFDict);
    acroForm.set(PDFName.of('XFA'), PDFString.of('<xdp:xdp/>'));
    const warnings: PdfBastionWarning[] = [];
    const out = await pdf(await doc.save())
      .fillForm({ name: 'Ann' })
      .save({ onWarning: (warning) => warnings.push(warning) });
    expect(warnings.map((warning) => warning.code)).toEqual(['XFA_REMOVED']);
    const saved = (await loadPdf(out)).catalog.lookup(PDFName.of('AcroForm'), PDFDict);
    expect(saved.has(PDFName.of('XFA'))).toBe(false);
  });
});

describe('flattenForm', () => {
  it('turns the fields into page content', async () => {
    const filled = await pdf(await formFields())
      .fillForm({ name: 'Ann', agree: true })
      .save();
    const out = await pdf(filled).flattenForm().save();
    expect((await loadPdf(out)).getForm().getFields()).toEqual([]);
    // Each field appearance is now drawn by the page (an XObject per widget).
    expect((await pageContent(out, 1)).match(/ Do\b/g)?.length).toBeGreaterThanOrEqual(7);
  });

  it('leaves a document without a form unchanged', async () => {
    const input = await samplePdf({ pages: 1 });
    const out = await pdf(input).flattenForm().save();
    expect(shownText(await pageContent(out, 1))).toEqual(['Page p1']);
  });
});

describe('signVisual', () => {
  const area = { x: 300, y: 600, width: 200, height: 60 };

  it('writes a typed signature in the area, and the date under it', async () => {
    const out = await pdf(await samplePdf({ pages: 2 }))
      .signVisual({
        signature: { text: 'Ann Smith' },
        page: 'last',
        area,
        date: { locale: 'fr-FR', style: 'long' },
      })
      .save();
    expect(shownText(await pageContent(out, 1))).toEqual(['Page p1']);
    const [, signature, date] = shownText(await pageContent(out, 2));
    expect(signature).toBe('Ann Smith');
    expect(date).toMatch(/^\d{1,2} [a-zéû]+ \d{4}$/);
    const fonts = (await pageContent(out, 2)).match(/\/(\S+)-\d+ [\d.]+ Tf/g);
    // Times-Italic by default, sized to fill the area; the date in Helvetica 10.
    expect(fonts?.[1]).toMatch(/^\/Times-Italic-\d+ [\d.]+ Tf$/);
    expect(fonts?.[2]).toMatch(/^\/Helvetica-\d+ 10 Tf$/);
  });

  it('adds initials on the other pages', async () => {
    const out = await pdf(await samplePdf({ pages: 3 }))
      .signVisual({ signature: { text: 'Ann Smith' }, page: 2, area, initials: { text: 'AS' } })
      .save();
    expect(shownText(await pageContent(out, 1))).toEqual(['Page p1', 'AS']);
    expect(shownText(await pageContent(out, 2))).toEqual(['Page p2', 'Ann Smith']);
    expect(shownText(await pageContent(out, 3))).toEqual(['Page p3', 'AS']);
  });

  it('signs every page with page: "all"', async () => {
    const out = await pdf(await samplePdf({ pages: 2 }))
      .signVisual({ signature: { text: 'A' }, page: 'all', area, initials: { text: 'X' } })
      .save();
    expect(shownText(await pageContent(out, 1))).toEqual(['Page p1', 'A']);
    expect(shownText(await pageContent(out, 2))).toEqual(['Page p2', 'A']);
  });

  it('fits an image signature in the area, centered', async () => {
    // A 40 × 20 image: contained in 200 × 60, it is 120 × 60, 40 points from each side.
    const image = await pdf(await samplePdf({ pages: 1, size: [40, 20] })).toImages({ dpi: 72 });
    const input = await samplePdf({ pages: 1, size: [600, 800] });
    const out = await pdf(input)
      .signVisual({ signature: { image: image[0]?.bytes ?? new Uint8Array() }, page: 1, area })
      .save();
    // Drawn in PDF space (y up): bottom = 800 − (600 + 60).
    expect(await pageContent(out, 1)).toContain('120 0 0 60 340 140 cm');
  });

  it('names a character the signature font cannot write', async () => {
    const error = await rejection(
      pdf(await samplePdf({ pages: 1 }))
        .signVisual({ signature: { text: 'Łukasz' }, page: 1, area })
        .save(),
    );
    expect(error.code).toBe('INVALID_ARGUMENT');
    expect(error.message).toContain('U+0141');
  });

  it('refuses an invalid date locale', async () => {
    const error = await rejection(
      pdf(await samplePdf({ pages: 1 }))
        .signVisual({ signature: { text: 'A' }, page: 1, area, date: { locale: 'not a locale!' } })
        .save(),
    );
    expect(error.code).toBe('INVALID_ARGUMENT');
  });

  it('refuses a page that does not exist', async () => {
    const error = await rejection(
      pdf(await samplePdf({ pages: 1 }))
        .signVisual({ signature: { text: 'A' }, page: 5, area })
        .save(),
    );
    expect(error.code).toBe('PAGE_OUT_OF_RANGE');
  });
});

describe('openDocument form', () => {
  it('gives values that fillForm takes back', async () => {
    const filled = await pdf(await formFields())
      .fillForm({
        name: 'Zoé',
        code: 'AB12',
        notes: 'Line 1\nLine 2',
        agree: true,
        size: 'M',
        country: 'DE',
        languages: ['fr', 'de'],
      })
      .save();
    let values: FormValues;
    {
      await using doc = await openDocument(filled);
      values = await doc.form.values();
      const fields = await doc.form.fields();
      expect(fields.find((field) => field.name === 'size')?.value).toBe('M');
    }
    expect(values).toEqual({
      name: 'Zoé',
      code: 'AB12',
      notes: 'Line 1\nLine 2',
      agree: true,
      size: 'M',
      country: 'DE',
      languages: ['fr', 'de'],
    });
    // Into a blank copy of the form, then read back: the same values.
    const copy = await pdf(await formFields())
      .fillForm(values)
      .save();
    await using again = await openDocument(copy);
    expect(await again.form.values()).toEqual(values);
  });
});
