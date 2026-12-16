/**
 * `fillForm` and `flattenForm` on pdf-lib's AcroForm support.
 */
import {
  PDFCheckBox,
  type PDFContext,
  PDFDict,
  PDFDropdown,
  type PDFField,
  type PDFFont,
  type PDFForm,
  PDFName,
  PDFOptionList,
  PDFRadioGroup,
  PDFRef,
  PDFSignature,
  PDFStream,
  PDFTextField,
} from '@cantoo/pdf-lib';
import {
  type OperationContext,
  type OperationImplementation,
  PdfBastionError,
} from '@pdfbastion/core';
import type { FormsArgs } from '@pdfbastion/core/internal';
import {
  appearancePlacement,
  arrayOf,
  type Matrix,
  multiply,
  numberOf,
  type PdfLibDocument,
} from '@pdfbastion/core/internal/pdf-lib';

type Context = OperationContext<PdfLibDocument>;
type Value = FormsArgs<'fillForm'>['values'][string];

/**
 * The document's AcroForm. XFA data (forms drawn by Adobe's XML Forms Architecture) is removed
 * first, with a warning: pdf-lib cannot update it, and viewers would show the stale XFA values
 * instead of the filled fields.
 */
export function acroForm(ctx: Context): PDFForm {
  const pdf = ctx.doc.pdf;
  const dict = pdf.catalog.lookupMaybe(PDFName.of('AcroForm'), PDFDict);
  if (dict?.has(PDFName.of('XFA'))) {
    dict.delete(PDFName.of('XFA'));
    ctx.warn(
      'XFA_REMOVED',
      'The form also had XFA data, which was removed: viewers now show the AcroForm fields.',
    );
  }
  return pdf.getForm();
}

function invalid(field: string, message: string): PdfBastionError {
  return new PdfBastionError('INVALID_ARGUMENT', `Field "${field}": ${message}`, {
    details: { field },
  });
}

function notFillable(name: string): PdfBastionError {
  return invalid(name, 'buttons and signature fields cannot be filled.');
}

function asList(value: Value): string[] {
  return typeof value === 'string' ? [value] : Array.isArray(value) ? value : [];
}

function checkOptions(name: string, chosen: readonly string[], options: readonly string[]): void {
  for (const option of chosen) {
    if (!options.includes(option)) {
      throw invalid(name, `"${option}" is not one of its options (${options.join(', ')}).`);
    }
  }
}

/** Empty a field of any type that holds a value. */
function clearValue(field: PDFField, name: string): void {
  if (field instanceof PDFTextField) field.setText('');
  else if (field instanceof PDFCheckBox) field.uncheck();
  else if (
    field instanceof PDFRadioGroup ||
    field instanceof PDFDropdown ||
    field instanceof PDFOptionList
  ) {
    field.clear();
  } else throw notFillable(name);
}

/** Set one field, after checking the value suits its type and options. `null` clears it. */
export function setValue(field: PDFField, name: string, value: Value): void {
  if (value === null) {
    clearValue(field, name);
    return;
  }
  if (field instanceof PDFTextField) {
    if (typeof value !== 'string') throw invalid(name, 'a text field takes a string.');
    const max = field.getMaxLength();
    if (max !== undefined && value.length > max) {
      throw invalid(name, `the text is longer than the field allows (${max} characters).`);
    }
    field.setText(value);
  } else if (field instanceof PDFCheckBox) {
    if (typeof value !== 'boolean') throw invalid(name, 'a checkbox takes true or false.');
    if (value) field.check();
    else field.uncheck();
  } else if (field instanceof PDFRadioGroup) {
    if (typeof value !== 'string') throw invalid(name, 'a radio group takes the chosen option.');
    checkOptions(name, [value], field.getOptions());
    field.select(value);
  } else if (field instanceof PDFDropdown || field instanceof PDFOptionList) {
    const chosen = asList(value);
    if (typeof value === 'boolean') throw invalid(name, 'a choice field takes options.');
    if (chosen.length > 1 && !field.isMultiselect()) {
      throw invalid(name, 'only one option can be selected.');
    }
    if (!(field instanceof PDFDropdown && field.isEditable())) {
      checkOptions(name, chosen, field.getOptions());
    }
    if (chosen.length === 0) field.clear();
    else field.select(chosen);
  } else {
    throw notFillable(name);
  }
}

/** Redraw a field; text that the form font cannot draw fails with INVALID_ARGUMENT. */
export function updateAppearance(field: PDFField, name: string, formFont: () => PDFFont): void {
  if (field instanceof PDFCheckBox || field instanceof PDFRadioGroup) {
    field.defaultUpdateAppearances();
    return;
  }
  if (!(
    field instanceof PDFTextField ||
    field instanceof PDFDropdown ||
    field instanceof PDFOptionList
  )) {
    return;
  }
  const font = formFont();
  const characters = new Set(font.getCharacterSet());
  // A list shows all its options, a dropdown the selected one.
  const texts =
    field instanceof PDFTextField
      ? [field.getText() ?? '']
      : field instanceof PDFOptionList
        ? field.getOptions()
        : field.getSelected();
  for (const text of texts) {
    for (const char of text) {
      if (char === '\n' || char === '\r' || characters.has(char.codePointAt(0) ?? 0)) continue;
      throw invalid(
        name,
        `"${char}" cannot be written with the form's font (Helvetica, Latin-1 only).`,
      );
    }
  }
  // Size 0 means "fit the field". Drawing replaces it by the size it found: put 0 back, so the
  // next value is fitted too, here and in viewers.
  const automatic = /(?:^|\s)0(?:\.0*)?\s+Tf\b/.test(field.acroField.getDefaultAppearance() ?? '');
  field.defaultUpdateAppearances(font);
  if (automatic) field.acroField.setFontSize(0);
}

/**
 * pdf-lib draws the appearances of flattened fields at their own size, from the corner of the
 * field. When that is not where a reader shows them (a page that was resized, files of other
 * tools), give the field a copy whose matrix places it.
 */
function fitAppearances(context: PDFContext, widget: PDFDict): void {
  const appearances = widget.lookupMaybe(PDFName.of('AP'), PDFDict);
  const normal = appearances?.get(PDFName.of('N'));
  if (!appearances || !normal) return;
  const rect = arrayOf(context, widget.get(PDFName.of('Rect')))?.asArray() ?? [];
  const [x = 0, y = 0] = rect.map((value) => numberOf(context, value));

  const fit = (ref: PDFRef): PDFRef => {
    const stream = context.lookup(ref);
    const placement = stream instanceof PDFStream && appearancePlacement(widget, stream);
    if (!placement) return ref;
    const own = arrayOf(context, stream.dict.get(PDFName.of('Matrix')))?.asArray();
    const matrix = (own?.map((value) => numberOf(context, value) ?? 0) ?? [
      1, 0, 0, 1, 0, 0,
    ]) as unknown as Matrix;
    const fitted = multiply(multiply(matrix, placement), [1, 0, 0, 1, -x, -y]);
    if (fitted.every((value, i) => Math.abs(value - (matrix[i] ?? 0)) < 0.001)) return ref;
    const copy = stream.clone(context);
    copy.dict.set(PDFName.of('Matrix'), context.obj([...fitted]));
    return context.register(copy);
  };

  let fitted: PDFRef | PDFDict;
  if (normal instanceof PDFRef && context.lookup(normal) instanceof PDFStream) {
    fitted = fit(normal);
  } else {
    const states = context.lookup(normal);
    if (!(states instanceof PDFDict)) return;
    const copy = states.clone(context);
    for (const [state, value] of states.entries()) {
      if (value instanceof PDFRef) copy.set(state, fit(value));
    }
    fitted = copy;
  }
  const own = appearances.clone(context);
  own.set(PDFName.of('N'), fitted);
  widget.set(PDFName.of('AP'), own);
}

/**
 * Flatten the form: field appearances become page content and the fields are removed. Fields
 * without an appearance (forms that rely on the viewer's NeedAppearances) get one first.
 */
function flatten(ctx: Context, form: PDFForm, font: () => PDFFont): void {
  const fields = form.getFields();
  if (fields.some((field) => field instanceof PDFSignature)) {
    ctx.warn(
      'SIGNATURES_REMOVED',
      'Flattening removed the signature fields: the document is no longer digitally signed.',
    );
  }
  for (const field of fields) {
    if (!(field instanceof PDFSignature) && field.needsAppearancesUpdate()) {
      updateAppearance(field, field.getName(), font);
    }
  }
  for (const field of fields) {
    for (const { dict } of field.acroField.getWidgets()) fitAppearances(ctx.doc.pdf.context, dict);
  }
  form.flatten({ updateFieldAppearances: false });
}

/** The form's default font (Helvetica), embedded only when a text appearance is drawn. */
export function lazyFont(form: PDFForm): () => PDFFont {
  let font: PDFFont | undefined;
  return () => (font ??= form.getDefaultFont());
}

/** @internal */
export const fillForm: OperationImplementation = {
  run: (ctx, raw) => {
    const context = ctx as Context;
    const args = raw as FormsArgs<'fillForm'>;
    const form = acroForm(context);
    const font = lazyFont(form);
    const filled: [PDFField, string][] = [];
    for (const [name, value] of Object.entries(args.values)) {
      const field = form.getFieldMaybe(name);
      if (!field) {
        if (args.ignoreUnknownFields === true) continue;
        throw new PdfBastionError('FORM_FIELD_NOT_FOUND', `The form has no field "${name}".`, {
          details: { field: name, fields: form.getFields().map((f) => f.getName()) },
        });
      }
      setValue(field, name, value);
      filled.push([field, name]);
    }
    for (const [field, name] of filled) updateAppearance(field, name, font);
    if (args.flatten === true) flatten(context, form, font);
    return Promise.resolve();
  },
};

/** @internal */
export const flattenForm: OperationImplementation = {
  run: (ctx) => {
    const context = ctx as Context;
    const pdf = context.doc.pdf;
    if (!pdf.catalog.has(PDFName.of('AcroForm'))) return Promise.resolve();
    const form = acroForm(context);
    flatten(context, form, lazyFont(form));
    return Promise.resolve();
  },
};
