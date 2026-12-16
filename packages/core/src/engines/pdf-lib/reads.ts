/**
 * What `openDocument()` reads with pdf-lib: form fields and values, annotations, attachments,
 * bookmarks, layers and page labels. Rectangles are in the public frame. Loaded on first use.
 */
import {
  decodePDFRawStream,
  PDFButton,
  PDFCheckBox,
  type PDFDict,
  type PDFDocument,
  PDFDropdown,
  type PDFField,
  PDFHexString,
  type PDFObject,
  PDFOptionList,
  type PDFPage,
  PDFRadioGroup,
  PDFRawStream,
  PDFSignature,
  PDFString,
  PDFTextField,
} from '@cantoo/pdf-lib';

import type { Annotation, Bookmark, FormField, FormFieldWidget } from '../../api/document.ts';
import type { Rect } from '../../api/geometry.ts';
import type { FormValues } from '../../api/operations.ts';
import type { OutputFile } from '../../api/results.ts';
import { PdfBastionError } from '../../errors.ts';
import { pageAnnotations } from './annotations.ts';
import { pageFrame, toPublicRect } from './draw.ts';
import {
  arrayOf,
  dictOf,
  name,
  nameOf,
  nameTreeEntries,
  numberOf,
  resolve,
  textOf,
  walkFields,
} from './objects.ts';
import { readOutline } from './outline.ts';

export { listLayers } from './layers.ts';
export { pageLabelTexts } from './page-labels.ts';

const round = (value: number): number => Math.round(value * 100) / 100;

function fieldType(field: PDFField): FormField['type'] | undefined {
  if (field instanceof PDFTextField) return 'text';
  if (field instanceof PDFCheckBox) return 'checkbox';
  if (field instanceof PDFRadioGroup) return 'radio';
  if (field instanceof PDFDropdown) return 'dropdown';
  if (field instanceof PDFOptionList) return 'listbox';
  if (field instanceof PDFSignature) return 'signature';
  if (field instanceof PDFButton) return 'button';
  return undefined;
}

/** A field's value as `fillForm` takes it back; `undefined` when it has none to give. */
function fieldValue(field: PDFField): FormValues[string] | undefined {
  if (field instanceof PDFTextField) return field.getText() ?? '';
  if (field instanceof PDFCheckBox) return field.isChecked();
  if (field instanceof PDFRadioGroup) return field.getSelected();
  // The shape depends on the type of the field only, never on what is chosen.
  if (field instanceof PDFDropdown) return field.getSelected()[0];
  if (field instanceof PDFOptionList) return field.getSelected();
  return undefined;
}

function fieldOptions(field: PDFField): string[] | undefined {
  if (
    field instanceof PDFRadioGroup ||
    field instanceof PDFDropdown ||
    field instanceof PDFOptionList
  ) {
    return field.getOptions();
  }
  return undefined;
}

/**
 * Finds the index of the page showing a form widget, from its /P entry or the pages' /Annots. The
 * pages are read on first need.
 */
function pageFinder(pdf: PDFDocument): (widget: PDFDict) => number | undefined {
  let byPage: Map<PDFObject, number> | undefined;
  let byAnnotation: Map<PDFObject, number> | undefined;
  return (widget) => {
    byPage ??= new Map(pdf.getPages().map((page, index) => [page.ref, index]));
    const pageRef = widget.get(name('P'));
    const index = pageRef && byPage.get(pageRef);
    if (index !== undefined) return index;
    if (!byAnnotation) {
      byAnnotation = new Map();
      for (const [at, page] of pdf.getPages().entries()) {
        for (const entry of page.node.Annots()?.asArray() ?? []) {
          if (!byAnnotation.has(entry)) byAnnotation.set(entry, at);
        }
      }
    }
    const ref = pdf.context.getObjectRef(widget);
    return byAnnotation.get(widget) ?? (ref && byAnnotation.get(ref));
  };
}

/** The /Rect of an annotation, in the public frame of its page. */
function publicArea(page: PDFPage, annotation: PDFDict): Rect {
  const { context } = page.doc;
  const box = arrayOf(context, annotation.get(name('Rect')));
  const [x1 = 0, y1 = 0, x2 = 0, y2 = 0] = [0, 1, 2, 3].map(
    (i) => (box ? numberOf(context, box.get(i)) : undefined) ?? 0,
  );
  const rect = toPublicRect(pageFrame(page), {
    left: Math.min(x1, x2),
    bottom: Math.min(y1, y2),
    right: Math.max(x1, x2),
    top: Math.max(y1, y2),
  });
  return {
    x: round(rect.x),
    y: round(rect.y),
    width: round(rect.width),
    height: round(rect.height),
  };
}

/** The places of a field, in the order of the file; `undefined` for a widget that no page shows. */
function fieldWidgets(
  pdf: PDFDocument,
  field: PDFField,
  options: readonly string[] | undefined,
  pageOf: (widget: PDFDict) => number | undefined,
): (FormFieldWidget | undefined)[] {
  let button = 0;
  return field.acroField.getWidgets().map((widget) => {
    // As `fillForm` does: the nth button that can be on stands for the nth option.
    const option =
      field instanceof PDFRadioGroup && widget.getOnValue() ? options?.[button++] : undefined;
    const index = pageOf(widget.dict);
    if (index === undefined) return undefined;
    return {
      page: index + 1,
      area: publicArea(pdf.getPage(index), widget.dict),
      ...(option === undefined ? {} : { option }),
    };
  });
}

/** What a text field takes. */
function textLimits(field: PDFField): Pick<FormField, 'multiline' | 'maxLength'> {
  if (!(field instanceof PDFTextField)) return {};
  const { dict } = field.acroField;
  const max = numberOf(dict.context, field.acroField.getInheritableAttribute(name('MaxLen')));
  return {
    multiline: field.isMultiline(),
    ...(max === undefined || max < 0 ? {} : { maxLength: max }),
  };
}

/** Fields of an AcroForm document; empty without a form. @internal */
export function formFields(pdf: PDFDocument): FormField[] {
  if (!pdf.catalog.has(name('AcroForm'))) return [];
  const pageOf = pageFinder(pdf);
  const out: FormField[] = [];
  for (const field of pdf.getForm().getFields()) {
    const type = fieldType(field);
    if (!type) continue;
    const value = fieldValue(field);
    const options = fieldOptions(field);
    const places = fieldWidgets(pdf, field, options, pageOf);
    const [first] = places;
    const widgets = places.filter((place) => place !== undefined);
    out.push({
      name: field.getName(),
      type,
      value: value === undefined ? null : value,
      ...(options === undefined ? {} : { options }),
      required: field.isRequired(),
      readOnly: field.isReadOnly(),
      ...(first === undefined ? {} : { page: first.page, area: first.area }),
      ...(widgets.length === 0 ? {} : { widgets }),
      ...textLimits(field),
    });
  }
  return out;
}

/** The form's values, ready for `fillForm()`: buttons, signatures and choices not made left out. @internal */
export function formValues(pdf: PDFDocument): FormValues {
  const values: Record<string, FormValues[string]> = {};
  if (!pdf.catalog.has(name('AcroForm'))) return values;
  for (const field of pdf.getForm().getFields()) {
    const value = fieldValue(field);
    if (value !== undefined) values[field.getName()] = value;
  }
  return values;
}

/**
 * Annotations of the selected pages (0-based indexes), in page then `/Annots` order. Popups are
 * left out: they only show their parent's text.
 *
 * @internal
 */
export function listAnnotations(pdf: PDFDocument, indexes: readonly number[]): Annotation[] {
  const context = pdf.context;
  const out: Annotation[] = [];
  for (const index of indexes) {
    const page = pdf.getPage(index);
    for (const annotation of pageAnnotations(page, index + 1)) {
      if (annotation.type === 'popup') continue;
      const contents = textOf(context, annotation.dict.get(name('Contents')));
      const author = textOf(context, annotation.dict.get(name('T')));
      out.push({
        id: annotation.id,
        type: annotation.type,
        page: index + 1,
        area: publicArea(page, annotation.dict),
        ...(contents === undefined ? {} : { contents }),
        ...(author === undefined ? {} : { author }),
      });
    }
  }
  return out;
}

interface EmbeddedFile {
  readonly name: string;
  readonly stream: PDFRawStream | undefined;
  readonly size: number | undefined;
}

/**
 * Entries of the embedded-files name tree: tree key, file specification, and the file name
 * readers show (`/UF`, `/F`, else the key). @internal
 */
export function attachmentEntries(
  pdf: PDFDocument,
): { key: string; value: PDFObject; name: string }[] {
  const context = pdf.context;
  const names = dictOf(context, pdf.catalog.get(name('Names')));
  return nameTreeEntries(context, names?.get(name('EmbeddedFiles'))).map(([key, value]) => {
    const spec = dictOf(context, value);
    const fileName =
      (spec && (textOf(context, spec.get(name('UF'))) ?? textOf(context, spec.get(name('F'))))) ||
      key;
    return { key, value, name: fileName };
  });
}

function embeddedFiles(pdf: PDFDocument): EmbeddedFile[] {
  const context = pdf.context;
  return attachmentEntries(pdf).map(({ value, name: fileName }) => {
    const spec = dictOf(context, value);
    const files = dictOf(context, spec?.get(name('EF')));
    const entry = files?.get(name('UF')) ?? files?.get(name('F'));
    const stream = entry ? context.lookup(entry) : undefined;
    const raw = stream instanceof PDFRawStream ? stream : undefined;
    const params = dictOf(context, raw?.dict.get(name('Params')));
    return { name: fileName, stream: raw, size: numberOf(context, params?.get(name('Size'))) };
  });
}

function fileBytes(file: EmbeddedFile): Uint8Array<ArrayBuffer> {
  if (!file.stream) return new Uint8Array(0);
  try {
    return new Uint8Array(decodePDFRawStream(file.stream).decode());
  } catch (cause) {
    throw new PdfBastionError('CORRUPT_FILE', `The attachment "${file.name}" cannot be read.`, {
      details: { name: file.name },
      cause,
    });
  }
}

/** Embedded files, with their sizes (decoded when the file does not give it). @internal */
export function listAttachments(pdf: PDFDocument): { name: string; size: number }[] {
  return embeddedFiles(pdf).map((file) => ({
    name: file.name,
    size: file.size ?? fileBytes(file).length,
  }));
}

/** One embedded file. Throws `INVALID_ARGUMENT` for an unknown name. @internal */
export function getAttachment(pdf: PDFDocument, fileName: string): OutputFile {
  const file = embeddedFiles(pdf).find((candidate) => candidate.name === fileName);
  if (!file) {
    throw new PdfBastionError('INVALID_ARGUMENT', `There is no attachment named "${fileName}".`, {
      details: { name: fileName },
    });
  }
  const subtype = file.stream ? nameOf(pdf.context, file.stream.dict.get(name('Subtype'))) : '';
  const mimeType = subtype?.includes('/') === true ? subtype : 'application/octet-stream';
  return { name: file.name, bytes: fileBytes(file), mimeType };
}

/** The outline as a tree. @internal */
export function bookmarkTree(pdf: PDFDocument): Bookmark[] {
  interface Node {
    title: string;
    page: number | null;
    children: Node[];
  }
  const root: Node[] = [];
  const stack: Node[][] = [root];
  for (const entry of readOutline(pdf, Number.POSITIVE_INFINITY)) {
    const node: Node = {
      title: entry.title,
      page: entry.pageIndex === undefined ? null : entry.pageIndex + 1,
      children: [],
    };
    stack.length = Math.min(stack.length, entry.level);
    (stack[entry.level - 1] ?? root).push(node);
    stack[entry.level] = node.children;
  }
  return root;
}

/** A signature as the file states it; nothing is checked. @internal */
export interface StoredSignature {
  readonly field: string | undefined;
  readonly page: number | undefined;
  readonly subFilter: string;
  readonly byteRange: readonly number[];
  readonly reason: string | undefined;
  readonly date: Date | undefined;
}

/** The page is a detail of the report: a damaged list of pages does not stop the verification. */
function signaturePage(
  pageOf: (widget: PDFDict) => number | undefined,
  widget: PDFDict,
): number | undefined {
  try {
    return pageOf(widget);
  } catch {
    return undefined;
  }
}

/** The signed signature fields of a document. @internal */
export function storedSignatures(pdf: PDFDocument): StoredSignature[] {
  const { context } = pdf;
  const pageOf = pageFinder(pdf);
  const out: StoredSignature[] = [];
  const acroForm = dictOf(context, pdf.catalog.get(name('AcroForm')));
  walkFields(context, arrayOf(context, acroForm?.get(name('Fields'))), (node, _ref, terminal) => {
    if (!terminal) return;
    const names: string[] = [];
    let type: string | undefined;
    let current: PDFDict | undefined = node;
    for (let depth = 0; current && depth < 64; depth += 1) {
      const part = textOf(context, current.get(name('T')));
      if (part !== undefined) names.unshift(part);
      type ??= nameOf(context, current.get(name('FT')));
      current = dictOf(context, current.get(name('Parent')));
    }
    const value = type === 'Sig' ? dictOf(context, node.get(name('V'))) : undefined;
    if (!value) return;
    const range = arrayOf(context, value.get(name('ByteRange')));
    const widget = dictOf(context, arrayOf(context, node.get(name('Kids')))?.get(0)) ?? node;
    const index = signaturePage(pageOf, widget);
    const date = resolve(context, value.get(name('M')));
    let signedAt: Date | undefined;
    try {
      if (date instanceof PDFString || date instanceof PDFHexString) signedAt = date.decodeDate();
    } catch {
      signedAt = undefined; // not a PDF date: reported as absent
    }
    out.push({
      field: names.length === 0 ? undefined : names.join('.'),
      page: index === undefined ? undefined : index + 1,
      subFilter: nameOf(context, value.get(name('SubFilter'))) ?? '',
      byteRange: range
        ? Array.from({ length: range.size() }, (_, i) => numberOf(context, range.get(i)) ?? -1)
        : [],
      reason: textOf(context, value.get(name('Reason'))),
      date: signedAt,
    });
  });
  return out;
}
