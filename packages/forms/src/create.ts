/**
 * `addFormFields`: new AcroForm fields on existing pages. The widgets follow the page rotation, so
 * fields are upright as displayed, and get an appearance every viewer can show.
 */
import {
  degrees,
  PDFHexString,
  PDFName,
  type PDFField,
  type PDFForm,
  type PDFPage,
  rectangle,
  type Rotation,
  setStrokingGrayscaleColor,
  stroke,
} from '@cantoo/pdf-lib';
import { type OperationContext, type OperationImplementation } from '@pdfbastion/core';
import type { FormsArgs } from '@pdfbastion/core/internal';
import {
  assertNewName,
  createSignatureField,
  pageFrame,
  pageIndex,
  type PdfLibDocument,
  userBounds,
} from '@pdfbastion/core/internal/pdf-lib';

import { acroForm, lazyFont, setValue, updateAppearance } from './fill.ts';

type Context = OperationContext<PdfLibDocument>;
type Field = FormsArgs<'addFormFields'>['fields'][number];
type Placement = Extract<Field, { type: 'text' }>['area'];

/** Font size of fields that can hold several lines: fitting them would make short texts huge. */
const DEFAULT_SIZE = 12;
/** Fit the text in the field (one line). */
const AUTOMATIC = 0;

/** Where a widget goes: its page and its box in the page's user space. */
interface Spot {
  readonly page: PDFPage;
  readonly rotate: Rotation;
  readonly rect: { x: number; y: number; width: number; height: number };
}

function spot(ctx: Context, pageNumber: number, area: Placement): Spot {
  const pdf = ctx.doc.pdf;
  const page = pdf.getPage(pageIndex(pageNumber, pdf.getPageCount()));
  const { left, bottom, right, top } = userBounds(pageFrame(page), [
    { x: area.x, y: area.y },
    { x: area.x + area.width, y: area.y + area.height },
  ]);
  return {
    page,
    rotate: degrees(((page.getRotation().angle % 360) + 360) % 360),
    rect: { x: left, y: bottom, width: right - left, height: top - bottom },
  };
}

/** Give the field's last widget its exact box: pdf-lib widens it by the border, and turns it. */
function placeLastWidget(field: PDFField, { rect }: Spot): void {
  field.acroField.getWidgets().at(-1)?.setRectangle(rect);
}

/** An empty signature field, ready to be signed. */
function addSignatureField(ctx: Context, form: PDFForm, name: string, at: Spot): PDFField {
  const { x, y, width, height } = at.rect;
  const { field, widget } = createSignatureField(form, name, at.page, {
    left: x,
    bottom: y,
    right: x + width,
    top: y + height,
  });

  // A thin frame, so the place to sign shows on paper and in viewers without signing support.
  // The same on every side: it needs no rotation.
  const { context } = ctx.doc.pdf;
  const frame = context.formXObject(
    [
      setStrokingGrayscaleColor(0),
      rectangle(0.5, 0.5, Math.max(0, width - 1), Math.max(0, height - 1)),
      stroke(),
    ],
    { BBox: [0, 0, width, height] },
  );
  widget.setNormalAppearance(context.register(frame));
  return field;
}

/** Create the field, its widgets and its value. */
function addField(ctx: Context, form: PDFForm, input: Field): PDFField {
  const { name } = input;
  if (input.type === 'radio') {
    const field = form.createRadioGroup(name);
    for (const option of input.options) {
      const at = spot(ctx, option.page, option.area);
      field.addOptionToPage(option.value, at.page, { ...at.rect, rotate: at.rotate });
      placeLastWidget(field, at);
    }
    if (input.selected !== undefined) setValue(field, name, input.selected);
    return field;
  }
  const at = spot(ctx, input.page, input.area);
  const box = { ...at.rect, rotate: at.rotate };
  switch (input.type) {
    case 'text': {
      const field = form.createTextField(name);
      field.addToPage(at.page, box);
      placeLastWidget(field, at);
      if (input.multiline === true) field.enableMultiline();
      field.setFontSize(input.fontSize ?? (input.multiline === true ? DEFAULT_SIZE : AUTOMATIC));
      if (input.maxLength !== undefined) field.setMaxLength(input.maxLength);
      if (input.value !== undefined) setValue(field, name, input.value);
      return field;
    }
    case 'checkbox': {
      const field = form.createCheckBox(name);
      field.addToPage(at.page, box);
      placeLastWidget(field, at);
      if (input.checked === true) field.check();
      return field;
    }
    case 'dropdown': {
      const field = form.createDropdown(name);
      field.addToPage(at.page, box);
      placeLastWidget(field, at);
      field.setFontSize(AUTOMATIC);
      field.setOptions([...input.options]);
      if (input.editable === true) field.enableEditing();
      if (input.value !== undefined) setValue(field, name, input.value);
      return field;
    }
    case 'listbox': {
      const field = form.createOptionList(name);
      field.addToPage(at.page, box);
      placeLastWidget(field, at);
      field.setFontSize(DEFAULT_SIZE);
      field.setOptions([...input.options]);
      if (input.multiple === true) field.enableMultiselect();
      if (input.values !== undefined) setValue(field, name, [...input.values]);
      return field;
    }
    case 'signature':
      return addSignatureField(ctx, form, name, at);
  }
}

/** @internal */
export const addFormFields: OperationImplementation = {
  run: (ctx, raw) => {
    const context = ctx as Context;
    const { fields } = raw as FormsArgs<'addFormFields'>;
    const form = acroForm(context);
    const font = lazyFont(form);
    for (const input of fields) {
      assertNewName(form, input.name);
      const field = addField(context, form, input);
      if (input.required === true) field.enableRequired();
      if (input.readOnly === true) field.enableReadOnly();
      if (input.tooltip !== undefined) {
        field.acroField.dict.set(PDFName.of('TU'), PDFHexString.fromText(input.tooltip));
      }
      if (input.type !== 'signature') updateAppearance(field, input.name, font);
    }
    return Promise.resolve();
  },
};
