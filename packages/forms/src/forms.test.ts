/**
 * The forms plugin through the public pipeline: fillForm, flattenForm and signVisual.
 */
import { PDFDict, type PDFHexString, PDFName, PDFString } from '@cantoo/pdf-lib';
import {
  type FormFieldInput,
  type FormValues,
  isPdfBastionError,
  openDocument,
  pdf,
  type PdfBastionError,
  type PdfBastionWarning,
  type Recipe,
  runRecipe,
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

describe('addFormFields', () => {
  const at = (y: number, page = 1) => ({ page, area: { x: 60, y, width: 200, height: 24 } });
  const everyType: readonly FormFieldInput[] = [
    { type: 'text', name: 'person.name', ...at(100), value: 'Zoé', required: true, tooltip: 'Nom' },
    { type: 'text', name: 'person.zip', ...at(130), maxLength: 5, fontSize: 10, readOnly: true },
    { type: 'text', name: 'notes', ...at(160), value: 'One\nTwo', multiline: true },
    { type: 'checkbox', name: 'agree', page: 1, area: { x: 60, y: 200, width: 14, height: 14 } },
    {
      type: 'checkbox',
      name: 'news',
      page: 1,
      area: { x: 90, y: 200, width: 14, height: 14 },
      checked: true,
    },
    {
      type: 'radio',
      name: 'size',
      options: [
        { value: 'Small', page: 1, area: { x: 60, y: 230, width: 14, height: 14 } },
        { value: 'Très grand', page: 2, area: { x: 60, y: 230, width: 14, height: 14 } },
      ],
      selected: 'Très grand',
    },
    { type: 'dropdown', name: 'country', ...at(260), options: ['FR', 'DE'], value: 'DE' },
    {
      type: 'dropdown',
      name: 'city',
      ...at(290),
      options: ['Paris'],
      value: 'Lyon',
      editable: true,
    },
    {
      type: 'listbox',
      name: 'languages',
      page: 2,
      area: { x: 60, y: 300, width: 200, height: 60 },
      options: ['en', 'fr', 'de'],
      values: ['en', 'de'],
      multiple: true,
    },
    { type: 'signature', name: 'signature', ...at(400, 2) },
  ];

  it('creates every field type, read back by openDocument', async () => {
    const out = await pdf(await samplePdf({ pages: 2 }))
      .addFormFields(everyType)
      .save();
    await using doc = await openDocument(out);
    const fields = await doc.formFields();
    expect(fields.map(({ name, type, value, page }) => [name, type, value, page] as const)).toEqual(
      [
        ['person.name', 'text', 'Zoé', 1],
        ['person.zip', 'text', '', 1],
        ['notes', 'text', 'One\nTwo', 1],
        ['agree', 'checkbox', false, 1],
        ['news', 'checkbox', true, 1],
        ['size', 'radio', 'Très grand', 1],
        ['country', 'dropdown', 'DE', 1],
        ['city', 'dropdown', 'Lyon', 1],
        ['languages', 'listbox', ['en', 'de'], 2],
        ['signature', 'signature', null, 2],
      ],
    );
    expect(fields.map(({ area }) => area)).toEqual(
      everyType.map((field) => (field.type === 'radio' ? field.options[0]?.area : field.area)),
    );
    expect(fields.filter((field) => field.required).map((field) => field.name)).toEqual([
      'person.name',
    ]);
    expect(fields.filter((field) => field.readOnly).map((field) => field.name)).toEqual([
      'person.zip',
    ]);
    expect(fields.find((field) => field.name === 'size')?.options).toEqual(['Small', 'Très grand']);
    const form = (await loadPdf(out)).getForm();
    expect(form.getTextField('person.zip').getMaxLength()).toBe(5);
    expect(form.getTextField('notes').isMultiline()).toBe(true);
    const tooltip = form.getTextField('person.name').acroField.dict.lookup(PDFName.of('TU'));
    expect((tooltip as PDFHexString).decodeText()).toBe('Nom');
  });

  it('gives the place of every radio button, with the option it selects', async () => {
    const blank = await pdf(await samplePdf({ pages: 2 }))
      .addFormFields(everyType)
      .save();
    await using doc = await openDocument(blank);
    const fields = await doc.formFields();
    const radio = everyType.find((field) => field.type === 'radio');
    expect(fields.find((field) => field.name === 'size')?.widgets).toEqual(
      radio?.options.map(({ value, page, area }) => ({ page, area, option: value })),
    );
    for (const { type, page, area, widgets } of fields) {
      if (type !== 'radio') expect(widgets).toEqual([{ page, area }]);
    }
    // The right button is the one that fillForm() turns on.
    for (const option of ['Small', 'Très grand']) {
      const filled = await loadPdf(await pdf(blank).fillForm({ size: option }).save());
      const on = filled
        .getForm()
        .getRadioGroup('size')
        .acroField.getWidgets()
        .findIndex((widget) => widget.getAppearanceState() === widget.getOnValue());
      const read = fields.find((field) => field.name === 'size');
      expect(read?.widgets?.[on]?.option).toBe(option);
    }
  });

  it('tells the fields that take several lines, and the longest text', async () => {
    const out = await pdf(await samplePdf({ pages: 2 }))
      .addFormFields(everyType)
      .save();
    await using doc = await openDocument(out);
    expect(
      (await doc.formFields())
        .filter((field) => 'multiline' in field || 'maxLength' in field)
        .map(({ name, multiline, maxLength }) => [name, multiline, maxLength]),
    ).toEqual([
      ['person.name', false, undefined],
      ['person.zip', false, 5],
      ['notes', true, undefined],
    ]);
  });

  it('gives fields that can be filled, then flattened', async () => {
    const values: FormValues = {
      'person.name': 'Ann',
      'person.zip': '75001',
      agree: true,
      news: false,
      size: 'Small',
      country: 'FR',
      languages: ['fr'],
    };
    const blank = await pdf(await samplePdf({ pages: 2 }))
      .addFormFields(everyType)
      .save();
    const filled = await pdf(blank).fillForm(values).save();
    {
      await using doc = await openDocument(filled);
      expect(await doc.formValues()).toMatchObject(values);
    }
    const flat = await pdf(filled).flattenForm().save();
    await using doc = await openDocument(flat);
    expect(await doc.formFields()).toEqual([]);
    const text = await pdf(flat).toText();
    for (const word of ['Ann', '75001', 'One', 'Two', 'FR', 'Lyon', 'fr']) {
      expect(text).toContain(word);
    }
    expect(text).not.toContain('Zoé');
  });

  it('draws fields the same on rotated pages, and once flattened', async () => {
    const fields: FormFieldInput[] = [
      { type: 'text', name: 'a', ...at(100), value: 'Short' },
      {
        type: 'text',
        name: 'b',
        ...at(130),
        value: 'A much longer text that has to shrink to fit',
      },
      { type: 'dropdown', name: 'c', ...at(160), options: ['Maroc'], value: 'Maroc' },
      {
        type: 'listbox',
        name: 'd',
        page: 1,
        area: { x: 60, y: 190, width: 200, height: 60 },
        options: ['Un', 'Deux'],
      },
      { type: 'signature', name: 'e', ...at(260) },
    ];
    const sizes: number[][] = [];
    for (const degrees of [undefined, 90, 180, 270] as const) {
      let page = pdf(await samplePdf({ pages: 1, size: [500, 500] }));
      if (degrees !== undefined) page = page.rotate({ degrees });
      const form = page.addFormFields(fields);
      const flat = form.flattenForm();
      const [live, flattened] = [
        await form.toImages({ dpi: 50 }),
        await flat.toImages({ dpi: 50 }),
      ];
      expect(flattened[0]?.bytes).toEqual(live[0]?.bytes);
      const runs = (await flat.toText({ withPositions: true })).filter(
        // Inside the fields: their text does not overflow.
        ({ area }) => area.x >= 60 && area.x + area.width <= 260 && area.y >= 100 && area.y <= 250,
      );
      sizes.push([...new Set(runs.map((run) => run.fontSize))].sort((x, y) => x - y));
      const letters = runs.map((run) => run.text.replace(/\s/g, '')).join('');
      expect([...letters].sort()).toEqual(
        [...'ShortAmuchlongertextthathastoshrinktofitMarocUnDeux'].sort(),
      );
    }
    // The long text, the list (12), and the text as high as its field.
    expect(sizes[0]).toHaveLength(3);
    expect(sizes[0]?.[1]).toBe(12);
    for (const other of sizes) expect(other).toEqual(sizes[0]);
  });

  it('flattens fields where they are shown on a resized page', async () => {
    const form = pdf(
      await pdf(await samplePdf({ pages: 1, size: [500, 500] }))
        .addFormFields([
          { type: 'text', name: 'a', ...at(100), value: 'Short' },
          {
            type: 'checkbox',
            name: 'b',
            page: 1,
            area: { x: 60, y: 150, width: 20, height: 20 },
            checked: true,
          },
          { type: 'checkbox', name: 'c', page: 1, area: { x: 90, y: 150, width: 20, height: 20 } },
        ])
        .save(),
    );
    for (const side of [250, 1000]) {
      const resized = form.resize({ size: { width: side, height: side } });
      const [live] = await resized.toImages({ dpi: 72 });
      const [flat] = await resized.flattenForm().toImages({ dpi: 72 });
      expect(flat?.bytes).toEqual(live?.bytes);
    }
  });

  it('fits each new value in the field', async () => {
    const size = async (value: string): Promise<number | undefined> => {
      const form = pdf(await samplePdf({ pages: 1 })).addFormFields([
        {
          type: 'text',
          name: 'a',
          ...at(200),
          value: 'x',
        },
      ]);
      const runs = await form.fillForm({ a: value }).flattenForm().toText({ withPositions: true });
      return runs.find((run) => run.area.y > 190)?.fontSize;
    };
    expect(await size('A much longer text that has to shrink to fit')).toBeLessThan(
      (await size('Short')) ?? 0,
    );
  });

  it('adds to a form that already has fields, on rotated pages too', async () => {
    const base = await pdf(await formFields())
      .rotate({ degrees: 90 })
      .save();
    const area = { x: 40, y: 50, width: 150, height: 20 };
    const out = await pdf(base)
      .addFormFields([
        { type: 'text', name: 'extra', page: 1, area, value: 'X' },
        { type: 'signature', name: 'sign', page: 1, area: { ...area, y: 100 } },
      ])
      .save();
    await using doc = await openDocument(out);
    const fields = await doc.formFields();
    expect(fields.map((field) => field.name)).toContain('languages');
    expect(fields.find((field) => field.name === 'extra')).toMatchObject({ area: area, page: 1 });
    expect(fields.find((field) => field.name === 'sign')?.area).toEqual({ ...area, y: 100 });
  });

  it.each([
    ['name', 'name'],
    ['name.first', 'name'],
    ['group', 'group.a'],
  ])('refuses "%s" when the form has "%s"', async (name, existing) => {
    const base = pdf(await formFields()).addFormFields([
      {
        type: 'checkbox',
        name: 'group.a',
        ...at(10),
      },
    ]);
    const error = await rejection(base.addFormFields([{ type: 'text', name, ...at(40) }]).save());
    expect(error.code).toBe('FORM_FIELD_EXISTS');
    expect(error.details).toEqual({ field: name, existing });
  });

  it.each<[string, FormFieldInput, string]>([
    ['an empty name', { type: 'text', name: '', ...at(10) }, 'INVALID'],
    ['an empty part in a name', { type: 'text', name: 'a..b', ...at(10) }, 'INVALID'],
    [
      'a value that is not an option',
      { type: 'dropdown', name: 'a', ...at(10), options: ['x'], value: 'y' },
      'INVALID_ARGUMENT',
    ],
    [
      'two values in a single list',
      { type: 'listbox', name: 'a', ...at(10), options: ['x', 'y'], values: ['x', 'y'] },
      'INVALID_ARGUMENT',
    ],
    [
      'the same option twice',
      { type: 'listbox', name: 'a', ...at(10), options: ['x', 'x'] },
      'INVALID',
    ],
    [
      'text over the maximum length',
      { type: 'text', name: 'a', ...at(10), maxLength: 2, value: 'abc' },
      'INVALID_ARGUMENT',
    ],
    [
      'a list option the font cannot write',
      { type: 'listbox', name: 'a', ...at(10), options: ['Ω'] },
      'INVALID_ARGUMENT',
    ],
    ['a missing page', { type: 'text', name: 'a', ...at(10, 9) }, 'PAGE_OUT_OF_RANGE'],
  ])('refuses %s', async (_, field, code) => {
    const error = await rejection(
      pdf(await samplePdf({ pages: 1 }))
        .addFormFields([field])
        .save(),
    );
    expect(error.code.startsWith(code)).toBe(true);
  });
});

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

  it('clears a field of any type with null', async () => {
    const blank = await formFields();
    const filled = await pdf(blank)
      .fillForm({
        name: 'Ann',
        code: '12345',
        notes: 'Text',
        agree: true,
        size: 'M',
        country: 'DE',
        languages: ['fr'],
      })
      .save();
    const names = ['name', 'code', 'notes', 'agree', 'size', 'country', 'languages'];
    const cleared = pdf(filled).fillForm(Object.fromEntries(names.map((name) => [name, null])));
    await using before = await openDocument(blank);
    await using after = await openDocument(await cleared.save());
    expect(await after.formFields()).toEqual(await before.formFields());
    // The recipe keeps null.
    const result = await runRecipe(JSON.parse(JSON.stringify(cleared.toRecipe())) as Recipe, {
      inputs: { 'input-1': filled },
    });
    if (result.kind !== 'pdf') throw new Error(result.kind);
    await using replayed = await openDocument(result.bytes);
    expect(await replayed.formValues()).toEqual(await before.formValues());
  });

  it('refuses to clear a signature field', async () => {
    const form = pdf(await samplePdf({ pages: 1 })).addFormFields([
      { type: 'signature', name: 's', page: 1, area: { x: 60, y: 60, width: 200, height: 40 } },
    ]);
    const error = await rejection(form.fillForm({ s: null }).save());
    expect(error.code).toBe('INVALID_ARGUMENT');
    expect(error.message).toContain('cannot be filled');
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
        pages: 'last',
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
      .signVisual({ signature: { text: 'Ann Smith' }, pages: [2], area, initials: { text: 'AS' } })
      .save();
    expect(shownText(await pageContent(out, 1))).toEqual(['Page p1', 'AS']);
    expect(shownText(await pageContent(out, 2))).toEqual(['Page p2', 'Ann Smith']);
    expect(shownText(await pageContent(out, 3))).toEqual(['Page p3', 'AS']);
  });

  it('signs every page with "all"', async () => {
    const out = await pdf(await samplePdf({ pages: 2 }))
      .signVisual({ signature: { text: 'A' }, pages: 'all', area, initials: { text: 'X' } })
      .save();
    expect(shownText(await pageContent(out, 1))).toEqual(['Page p1', 'A']);
    expect(shownText(await pageContent(out, 2))).toEqual(['Page p2', 'A']);
  });

  it('signs a selection of pages', async () => {
    const out = await pdf(await samplePdf({ pages: 4 }))
      .signVisual({ signature: { text: 'A' }, pages: [1, { from: 3 }], area })
      .save();
    const pages = await Promise.all([1, 2, 3, 4].map((page) => pageContent(out, page)));
    expect(pages.map((content) => shownText(content).includes('A'))).toEqual([
      true,
      false,
      true,
      true,
    ]);
  });

  it('fits an image signature in the area, centered', async () => {
    // A 40 × 20 image: contained in 200 × 60, it is 120 × 60, 40 points from each side.
    const image = await pdf(await samplePdf({ pages: 1, size: [40, 20] })).toImages({ dpi: 72 });
    const input = await samplePdf({ pages: 1, size: [600, 800] });
    const out = await pdf(input)
      .signVisual({ signature: { image: image[0]?.bytes ?? new Uint8Array() }, pages: [1], area })
      .save();
    // Drawn in PDF space (y up): bottom = 800 − (600 + 60).
    expect(await pageContent(out, 1)).toContain('120 0 0 60 340 140 cm');
  });

  it('names a character the signature font cannot write', async () => {
    const error = await rejection(
      pdf(await samplePdf({ pages: 1 }))
        .signVisual({ signature: { text: 'Łukasz' }, pages: [1], area })
        .save(),
    );
    expect(error.code).toBe('INVALID_ARGUMENT');
    expect(error.message).toContain('U+0141');
  });

  it('refuses an invalid date locale', async () => {
    const error = await rejection(
      pdf(await samplePdf({ pages: 1 }))
        .signVisual({
          signature: { text: 'A' },
          pages: [1],
          area,
          date: { locale: 'not a locale!' },
        })
        .save(),
    );
    expect(error.code).toBe('INVALID_ARGUMENT');
  });

  it('refuses a page that does not exist', async () => {
    const error = await rejection(
      pdf(await samplePdf({ pages: 1 }))
        .signVisual({ signature: { text: 'A' }, pages: [5], area })
        .save(),
    );
    expect(error.code).toBe('PAGE_OUT_OF_RANGE');
  });
});

describe('openDocument form', () => {
  it('gives values whose shape depends on the type of the field only', async () => {
    const at = (y: number) => ({ page: 1, area: { x: 60, y, width: 200, height: 40 } });
    const options = ['A', 'B'];
    const blank = await pdf(await samplePdf({ pages: 1 }))
      .addFormFields([
        { type: 'dropdown', name: 'dropdown', ...at(60), options },
        { type: 'listbox', name: 'one', ...at(120), options },
        { type: 'listbox', name: 'several', ...at(180), options, multiple: true },
        { type: 'radio', name: 'radio', options: [{ value: 'A', ...at(240) }] },
      ])
      .save();
    const read = async (bytes: Uint8Array) => {
      await using doc = await openDocument(bytes);
      const fields = await doc.formFields();
      return [fields.map((field) => field.value), await doc.formValues()];
    };
    expect(await read(blank)).toEqual([[null, [], [], null], { one: [], several: [] }]);
    const values = { dropdown: 'B', one: 'B', several: 'B', radio: 'A' };
    expect(await read(await pdf(blank).fillForm(values).save())).toEqual([
      ['B', ['B'], ['B'], 'A'],
      { dropdown: 'B', one: ['B'], several: ['B'], radio: 'A' },
    ]);
  });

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
      values = await doc.formValues();
      const fields = await doc.formFields();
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
    expect(await again.formValues()).toEqual(values);
  });
});
