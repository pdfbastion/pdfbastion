/**
 * `addSignature()`: a digital signature in the PAdES format (ETSI EN 319 142-1, level B-B), added
 * after the bytes of the file. Nothing is sent or downloaded.
 *
 * The signature cannot cover itself: the file is written with room for it, everything but that room
 * is hashed and signed, and the signature is put in the room.
 */
import {
  PDFArray,
  PDFHexString,
  PDFName,
  PDFNumber,
  type PDFDocument,
  type PDFField,
  PDFSignature,
  PDFString,
  type PDFWidgetAnnotation,
} from '@cantoo/pdf-lib';
import { type BinaryInput, PdfBastionError, type PdfSource } from '@pdfbastion/core';
import {
  convertImages,
  argsParser,
  checkOptions,
  openForSigning,
  openSignedFile,
  readFile,
  RUN_OPTIONS,
  type SignatureOptions,
  signatureOptionsSchema,
} from '@pdfbastion/core/internal';
import {
  AppearanceCanvas,
  arrayOf,
  assertNewName,
  createSignatureField,
  dictOf,
  type DrawingContext,
  numberOf,
  pageFinder,
  pageFrame,
  pageIndex,
  type PdfLibDocument,
  raiseSignatureFlags,
  signatureDrawer,
  toPublicRect,
  userBounds,
  type UserRect,
} from '@pdfbastion/core/internal/pdf-lib';

import { writeSignedData } from './cms-write.ts';
import { concat } from './der.ts';
import type { AddSignatureOptions } from './options.ts';
import { readSigner } from './signer.ts';
import { requestTimestamp } from './timestamp.ts';
import { check, requireWebCrypto } from './verify.ts';

/** Bytes kept for the signature, besides the certificates: the largest RSA value takes 2 048. */
const ROOM = 4096;
/** Bytes kept for a timestamp, which holds the certificates of its authority. */
const TIMESTAMP_ROOM = 16_384;
/** Space left and right of a typed signature, as a part of the height of the field. */
const TEXT_MARGIN = 0.08;
/** A number as long as any position in the file, replaced once the positions are known. */
const LATER = 9_999_999_999;

const parseOptions = argsParser<SignatureOptions>('addSignature', signatureOptionsSchema);

/** The options with each file replaced by a reference, as recipes have them, and the files. */
function splitFiles(options: AddSignatureOptions): {
  readonly written: SignatureOptions;
  readonly files: ReadonlyMap<string, BinaryInput>;
} {
  const files = new Map<string, BinaryInput>();
  const reference = (id: string, file: BinaryInput): { $input: string } => {
    files.set(id, file);
    return { $input: id };
  };
  const { field, appearance, reason, location } = options;
  let drawn: unknown = appearance;
  const signature = appearance?.signature as
    | { readonly image?: BinaryInput; readonly font?: string | { readonly file?: BinaryInput } }
    | undefined;
  if (appearance && signature) {
    const font = signature.font;
    drawn = {
      ...appearance,
      signature: {
        ...signature,
        ...(signature.image === undefined ? {} : { image: reference('image', signature.image) }),
        ...(typeof font === 'object' && font.file !== undefined
          ? { font: { ...font, file: reference('font', font.file) } }
          : {}),
      },
    };
  }
  return { written: parseOptions({ field, appearance: drawn, reason, location }), files };
}

/** Refuse a document whose author allows no change: signing would break the first signature. */
function checkCertified(pdf: PDFDocument): void {
  const { context, catalog } = pdf;
  const permissions = dictOf(context, catalog.get(PDFName.of('Perms')));
  const signature = dictOf(context, permissions?.get(PDFName.of('DocMDP')));
  const references = arrayOf(context, signature?.get(PDFName.of('Reference')));
  for (const item of references?.asArray() ?? []) {
    const parameters = dictOf(context, dictOf(context, item)?.get(PDFName.of('TransformParams')));
    if (numberOf(context, parameters?.get(PDFName.of('P'))) !== 1) continue;
    throw new PdfBastionError(
      'UNSUPPORTED_FEATURE',
      'addSignature(): the author of this document certified it and allows no change, not even a signature.',
    );
  }
}

type Appearance = NonNullable<SignatureOptions['appearance']>;

const NOWHERE: UserRect = { left: 0, bottom: 0, right: 0, top: 0 };

interface Place {
  readonly field: PDFField;
  readonly widget: PDFWidgetAnnotation | undefined;
}

/** The empty field to sign, which the document already has. */
function emptyField(field: PDFField, name: string): Place {
  if (!(field instanceof PDFSignature)) {
    throw new PdfBastionError(
      'FORM_FIELD_EXISTS',
      `addSignature(): the field "${name}" exists, and is not a signature field.`,
      { details: { field: name } },
    );
  }
  if (field.acroField.dict.lookup(PDFName.of('V'))) {
    throw new PdfBastionError(
      'INVALID_ARGUMENT',
      `addSignature(): the field "${name}" is already signed.`,
      { details: { field: name } },
    );
  }
  return { field, widget: field.acroField.getWidgets()[0] };
}

function newField(pdf: PDFDocument, name: string | undefined, look: Appearance | undefined): Place {
  const form = pdf.getForm();
  let free = name;
  if (free === undefined) {
    const taken = new Set(form.getFields().map((field) => field.getName().split('.')[0]));
    let number = 1;
    while (taken.has(`Signature${number}`)) number += 1;
    free = `Signature${number}`;
  }
  assertNewName(form, free);
  if (!look) return createSignatureField(form, free, pdf.getPage(0), NOWHERE);
  const { page, area } = look;
  if (page === undefined || area === undefined) {
    throw new PdfBastionError(
      'INVALID_ARGUMENT',
      'addSignature(): the appearance of a new field needs a page and an area.',
    );
  }
  const target = pdf.getPage(pageIndex(page, pdf.getPageCount()));
  const rect = userBounds(pageFrame(target), [
    { x: area.x, y: area.y },
    { x: area.x + area.width, y: area.y + area.height },
  ]);
  return createSignatureField(form, free, target, rect);
}

/** Draw the signature in the place of its field. */
async function draw(ctx: DrawingContext, { widget }: Place, look: Appearance): Promise<void> {
  const { pdf } = ctx.doc;
  const index = widget && pageFinder(pdf)(widget.dict);
  const box = widget?.getRectangle();
  if (!widget || index === undefined || !box || box.width <= 0 || box.height <= 0) {
    throw new PdfBastionError(
      'INVALID_ARGUMENT',
      'addSignature(): no page shows this field, so the signature cannot have an appearance.',
    );
  }
  const page = pdf.getPage(index);
  const rect = { left: box.x, bottom: box.y, right: box.x + box.width, top: box.y + box.height };
  const whole = toPublicRect(pageFrame(page), rect);
  // Readers cut what leaves the field, and slanted letters go a little past their width.
  const margin = 'text' in look.signature ? whole.height * TEXT_MARGIN : 0;
  const area = {
    x: whole.x + margin,
    y: whole.y,
    width: Math.max(1, whole.width - 2 * margin),
    height: whole.height,
  };
  const paint = await signatureDrawer(ctx, look.signature, area, 'addSignature appearance');
  const canvas = new AppearanceCanvas(pdf, page);
  paint(canvas);
  widget.setNormalAppearance(canvas.finish(rect));
}

/** Where `text` is in `bytes`, from `start`; -1 when it is not. */
function find(bytes: Uint8Array, text: string, start: number): number {
  const wanted = new TextEncoder().encode(text);
  const [first = 0] = wanted;
  for (let at = bytes.indexOf(first, start); at >= 0; at = bytes.indexOf(first, at + 1)) {
    if (wanted.every((byte, i) => bytes[at + i] === byte)) return at;
  }
  return -1;
}

const damaged = (cause?: unknown): PdfBastionError =>
  new PdfBastionError(
    'CORRUPT_FILE',
    'This file is damaged, and a signature cannot be added to it: repair() may rebuild it.',
    { cause },
  );

interface Prepared {
  /** The whole file, with zeros in the room for the signature. */
  readonly bytes: Uint8Array;
  /** The room, `<` and `>` included. */
  readonly start: number;
  readonly end: number;
}

/** Write the file with the signature dictionary, and the positions it covers. */
async function prepare(
  original: Uint8Array,
  { pdf, streamed }: PdfLibDocument,
  { field }: Place,
  { reason, location }: SignatureOptions,
  room: number,
): Promise<Prepared> {
  const { context } = pdf;
  const value = context.obj({
    Type: 'Sig',
    Filter: 'Adobe.PPKLite',
    SubFilter: 'ETSI.CAdES.detached',
  });
  const range = PDFArray.withContext(context);
  for (const number of [0, LATER, LATER, LATER]) range.push(PDFNumber.of(number));
  const zeros = '0'.repeat(room * 2);
  value.set(PDFName.of('ByteRange'), range);
  value.set(PDFName.of('Contents'), PDFHexString.of(zeros));
  // PAdES wants the date here, and not in the signature.
  value.set(PDFName.of('M'), PDFString.fromDate(new Date()));
  if (reason !== undefined) value.set(PDFName.of('Reason'), PDFHexString.fromText(reason));
  if (location !== undefined) value.set(PDFName.of('Location'), PDFHexString.fromText(location));
  field.acroField.dict.set(PDFName.of('V'), context.register(value));
  raiseSignatureFlags(pdf.getForm(), 3); // signed, and to be changed by additions only

  const bytes = await pdf.save({
    useObjectStreams: streamed === true,
    rewrite: false,
    updateFieldAppearances: false,
  });
  const kept = original.length;
  const start = find(bytes, `<${zeros}>`, kept);
  const later = String(LATER);
  const positions = find(bytes, `${later} ${later} ${later}`, kept);
  if (start < 0 || positions < 0 || original.some((byte, i) => bytes[i] !== byte)) throw damaged();
  const end = start + zeros.length + 2;
  const covered = `${start} ${end} ${bytes.length - end}`.padEnd(later.length * 3 + 2);
  bytes.set(new TextEncoder().encode(covered), positions);
  return { bytes, start, end };
}

export async function sign(
  source: PdfSource,
  options: AddSignatureOptions,
): Promise<Uint8Array<ArrayBuffer>> {
  checkOptions('addSignature()', options, [
    'signer',
    'field',
    'appearance',
    'reason',
    'location',
    'timestamp',
    ...RUN_OPTIONS,
  ]);
  const { signal, onProgress, timestamp } = options;
  if (timestamp !== undefined && typeof (timestamp as unknown) !== 'function') {
    throw new PdfBastionError('INVALID_ARGUMENT', 'addSignature(): timestamp must be a function.');
  }
  const step = (percent: number, stage: 'load' | 'run' | 'save'): void => {
    if (signal?.aborted) throw new PdfBastionError('ABORTED', 'The operation was aborted.');
    onProgress?.({ percent, step: stage === 'load' ? -1 : 0, stepCount: 1, stage });
  };
  const { written, files } = splitFiles(options);
  requireWebCrypto();
  step(0, 'load');
  const signer = await readSigner(options.signer);
  const { bytes: original, doc } = await openForSigning(source);
  step(30, 'run');

  checkCertified(doc.pdf);
  const look = written.appearance;
  const existing =
    written.field === undefined
      ? undefined
      : doc.pdf
          .getForm()
          .getFields()
          .find((field) => field.getName() === written.field);
  if (existing && (look?.page !== undefined || look?.area !== undefined)) {
    throw new PdfBastionError(
      'INVALID_ARGUMENT',
      `addSignature(): the field "${existing.getName()}" already has a place: leave out page and area.`,
    );
  }
  const place = existing
    ? emptyField(existing, existing.getName())
    : newField(doc.pdf, written.field, look);
  const ctx: DrawingContext = {
    doc,
    readInput: async (ref) => {
      const bytes = await readFile(files.get(ref.$input) as BinaryInput);
      // Of a file with several pages, the first one.
      const [[converted] = [bytes]] = await convertImages([bytes], { signal: options.signal });
      return converted;
    },
  };
  if (look) await draw(ctx, place, look);

  const room = signer.certificates.reduce(
    (size, { bytes }) => size + bytes.length,
    timestamp ? ROOM + TIMESTAMP_ROOM : ROOM,
  );
  const { bytes, start, end } = await prepare(original, doc, place, written, room);
  step(60, 'run');
  const covered = concat([bytes.subarray(0, start), bytes.subarray(end)]);
  const value = await writeSignedData(
    covered,
    signer,
    timestamp && ((signature) => requestTimestamp(timestamp, signature)),
  );
  if (value.length > room) {
    throw new PdfBastionError('SIGNER_FAILED', 'addSignature(): the signature is too large.');
  }
  const hex = Array.from(value, (byte) => byte.toString(16).padStart(2, '0')).join('');
  const out = new Uint8Array(bytes);
  out.set(new TextEncoder().encode(hex), start + 1);
  step(80, 'save');

  // Read the file again, as any software will: a damaged one may give something else.
  const name = place.field.getName();
  const { signatures } = await openSignedFile(out.slice(), undefined, signal);
  const stored = signatures.find((signature) => signature.field === name);
  const report = stored && (await check(out, stored, undefined));
  if (report?.status !== 'valid') throw damaged(report?.problems);
  step(100, 'save');
  return out;
}
