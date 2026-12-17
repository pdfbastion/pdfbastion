/**
 * What `signVisual()`, `addFormFields()` and `addSignature()` share: drawing a signature, and
 * creating a signature field.
 */
import {
  AnnotationFlags,
  PDFName,
  PDFNumber,
  type PDFField,
  type PDFForm,
  type PDFPage,
  PDFWidgetAnnotation,
} from '@cantoo/pdf-lib';

import { PdfBastionError } from '../../errors.ts';
import type { JsonRect, JsonSignature } from '../../operations/content-schemas.ts';
import { annotsOf } from './annotations.ts';
import {
  assertDrawable,
  type Canvas,
  containSize,
  type DrawingContext,
  drawImageBox,
  drawTextBlock,
  layoutText,
  loadFont,
  type UserRect,
} from './draw.ts';
import { embedImageInput } from './images.ts';

/** Typed signatures default to an italic serif, the closest standard font to handwriting. */
const SIGNATURE_FONT = 'Times-Italic';

/** A signature, contain-fitted and centered in the area. `what` names it in errors. @internal */
export async function signatureDrawer(
  ctx: DrawingContext,
  signature: JsonSignature,
  area: JsonRect,
  what: string,
): Promise<(canvas: Canvas) => void> {
  if ('image' in signature) {
    const embedded = await embedImageInput(ctx, signature.image, {
      label: 'The signature image',
      details: { input: signature.image.$input },
    });
    const size = containSize(embedded.width, embedded.height, area.width, area.height);
    const box = {
      x: area.x + (area.width - size.width) / 2,
      y: area.y + (area.height - size.height) / 2,
      ...size,
    };
    return (canvas) => {
      drawImageBox(canvas, embedded, box);
    };
  }
  const loaded = await loadFont(ctx, signature.font ?? SIGNATURE_FONT);
  assertDrawable(loaded, signature.text, what);
  // Without a size, the largest that fits the area (lines are not wrapped).
  const unit = layoutText(loaded.font, signature.text, 1);
  const size =
    signature.size ??
    Math.min(area.height / unit.height, unit.width > 0 ? area.width / unit.width : Infinity);
  const block = layoutText(loaded.font, signature.text, size);
  return (canvas) => {
    drawTextBlock(canvas, loaded.font, block, {
      left: area.x,
      top: area.y + (area.height - block.height) / 2,
      boxWidth: area.width,
      align: 'center',
      color: signature.color,
      opacity: signature.opacity,
    });
  };
}

/**
 * Fields are a tree along the dots of their names: a name cannot be both a field and a group.
 *
 * @internal
 */
export function assertNewName(form: PDFForm, name: string): void {
  const clash = form
    .getFields()
    .map((field) => field.getName())
    .find(
      (other) => other === name || other.startsWith(`${name}.`) || name.startsWith(`${other}.`),
    );
  if (clash === undefined) return;
  throw new PdfBastionError(
    'FORM_FIELD_EXISTS',
    clash === name
      ? `The form already has a field "${name}".`
      : `The field "${name}" cannot be added next to "${clash}": one name cannot contain the other.`,
    { details: { field: name, existing: clash } },
  );
}

/**
 * An empty signature field, without appearance. pdf-lib cannot create one: start from a text field
 * and make it a signature whose field and widget are one object, as signing tools expect.
 *
 * @internal
 */
export function createSignatureField(
  form: PDFForm,
  name: string,
  page: PDFPage,
  rect: UserRect,
): { readonly field: PDFField; readonly widget: PDFWidgetAnnotation } {
  const field = form.createTextField(name);
  const { dict } = field.acroField;
  dict.delete(PDFName.of('Kids'));
  dict.delete(PDFName.of('DA'));
  dict.set(PDFName.of('FT'), PDFName.of('Sig'));
  dict.set(PDFName.of('Type'), PDFName.of('Annot'));
  dict.set(PDFName.of('Subtype'), PDFName.of('Widget'));
  const widget = PDFWidgetAnnotation.fromDict(dict);
  widget.setRectangle({
    x: rect.left,
    y: rect.bottom,
    width: rect.right - rect.left,
    height: rect.top - rect.bottom,
  });
  widget.setP(page.ref);
  widget.setFlagTo(AnnotationFlags.Print, true);
  annotsOf(page).push(field.ref);
  raiseSignatureFlags(form, 1); // SignaturesExist: the document has a signature field
  return { field, widget };
}

/** Add flags to those the form has about signatures. @internal */
export function raiseSignatureFlags(form: PDFForm, flags: number): void {
  const { dict } = form.acroForm;
  const known = dict.lookupMaybe(PDFName.of('SigFlags'), PDFNumber)?.asNumber() ?? 0;
  dict.set(PDFName.of('SigFlags'), PDFNumber.of(known | flags));
}
