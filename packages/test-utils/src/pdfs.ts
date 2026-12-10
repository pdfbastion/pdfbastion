/**
 * Sample PDFs generated on the fly with pdf-lib: no third-party file, nothing to license, and
 * byte-identical on every run (fixed dates, no generated ids).
 */
import type { PDFRef } from '@cantoo/pdf-lib';
import {
  degrees,
  PDFDocument,
  type PDFPage,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFString,
  rgb,
  StandardFonts,
  type PDFDict,
} from '@cantoo/pdf-lib';

const FIXED_DATE = new Date('2026-01-01T00:00:00.000Z');
const LABEL = PDFName.of('PBLabel');

export interface SamplePdfOptions {
  /** Number of pages. Default 3. */
  readonly pages?: number;
  /** Label of each page (stored in the page dictionary, read back by `pageLabels`). Default `p1`, `p2`… */
  readonly labels?: readonly string[];
  /** Page size in points. Default A4. */
  readonly size?: readonly [number, number];
  readonly title?: string;
  /** Add an open action running JavaScript. */
  readonly javascript?: boolean;
  /** Top-level bookmarks: title and 1-based page. */
  readonly bookmarks?: readonly { readonly title: string; readonly page: number }[];
  /** Text fields: name and 1-based page. */
  readonly fields?: readonly { readonly name: string; readonly page: number }[];
}

async function build(options: SamplePdfOptions): Promise<PDFDocument> {
  const count = options.pages ?? 3;
  const doc = await PDFDocument.create({ updateMetadata: false });
  doc.setCreationDate(FIXED_DATE);
  doc.setModificationDate(FIXED_DATE);
  if (options.title !== undefined) doc.setTitle(options.title);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let n = 1; n <= count; n += 1) {
    const page = doc.addPage([...(options.size ?? [595.28, 841.89])] as [number, number]);
    const label = options.labels?.[n - 1] ?? `p${n}`;
    page.node.set(LABEL, PDFString.of(label));
    page.drawText(`Page ${label}`, { x: 72, y: page.getHeight() - 72, size: 14, font });
  }
  if (options.javascript) {
    doc.catalog.set(
      PDFName.of('OpenAction'),
      doc.context.obj({ S: 'JavaScript', JS: PDFString.of('app.alert("hello")') }),
    );
  }
  if (options.bookmarks && options.bookmarks.length > 0) addBookmarksTo(doc, options.bookmarks);
  if (options.fields) {
    const form = doc.getForm();
    for (const field of options.fields) {
      const page = doc.getPage(field.page - 1);
      form.createTextField(field.name).addToPage(page, { x: 72, y: 600, width: 200, height: 24 });
    }
  }
  return doc;
}

/** Top-level bookmarks to the given 1-based pages. */
export function addBookmarksTo(
  doc: PDFDocument,
  bookmarks: readonly { title: string; page: number }[],
): void {
  const context = doc.context;
  const rootRef = context.nextRef();
  const refs = bookmarks.map(() => context.nextRef());
  const pages = doc.getPages();
  bookmarks.forEach((bookmark, i) => {
    const page = pages[bookmark.page - 1];
    if (!page) throw new RangeError(`No page ${bookmark.page}`);
    const item: PDFDict = context.obj({});
    item.set(PDFName.of('Title'), PDFHexString.fromText(bookmark.title));
    item.set(PDFName.of('Parent'), rootRef);
    item.set(PDFName.of('Dest'), context.obj([page.ref, 'Fit']));
    const prev = refs[i - 1];
    const next = refs[i + 1];
    if (prev) item.set(PDFName.of('Prev'), prev);
    if (next) item.set(PDFName.of('Next'), next);
    context.assign(refs[i] as PDFRef, item);
  });
  const root: PDFDict = context.obj({ Type: 'Outlines' });
  root.set(PDFName.of('First'), refs[0] as PDFRef);
  root.set(PDFName.of('Last'), refs.at(-1) as PDFRef);
  root.set(PDFName.of('Count'), PDFNumber.of(refs.length));
  context.assign(rootRef, root);
  doc.catalog.set(PDFName.of('Outlines'), rootRef);
}

/** A sample PDF whose pages carry labels (`p1`, `p2`…) to check page order after operations. */
export async function samplePdf(options: SamplePdfOptions = {}): Promise<Uint8Array<ArrayBuffer>> {
  const doc = await build(options);
  return doc.save({ useObjectStreams: false, updateFieldAppearances: true });
}

/** A sample PDF encrypted with pdf-lib (AES-256 by default). */
export async function encryptedPdf(
  passwords: {
    readonly userPassword?: string;
    readonly ownerPassword: string;
    readonly algorithm?: 'AES-256' | 'AES-128' | 'RC4-128';
    /** Default: all allowed. */
    readonly permissions?: { readonly copying?: boolean; readonly printing?: boolean };
  },
  options: SamplePdfOptions = {},
): Promise<Uint8Array<ArrayBuffer>> {
  const doc = await build(options);
  doc.encrypt({
    ownerPassword: passwords.ownerPassword,
    ...(passwords.userPassword === undefined ? {} : { userPassword: passwords.userPassword }),
    algorithm: passwords.algorithm ?? 'AES-256',
    allowWeakCryptography: passwords.algorithm === 'RC4-128',
    permissions: {
      printing: passwords.permissions?.printing === false ? false : 'highResolution',
      copying: passwords.permissions?.copying ?? true,
      modifying: true,
      annotating: true,
      fillingForms: true,
      contentAccessibility: true,
      documentAssembly: true,
    },
  });
  return doc.save({ useObjectStreams: false });
}

/** Page labels written by `samplePdf`, in page order (`?` for pages without one). */
export async function pageLabels(bytes: Uint8Array, password?: string): Promise<string[]> {
  const doc = await PDFDocument.load(bytes, {
    updateMetadata: false,
    ...(password === undefined ? {} : { password }),
  });
  return doc.getPages().map((page) => {
    const value = page.node.get(LABEL);
    return value instanceof PDFString ? value.decodeText() : '?';
  });
}

/** Open a PDF with pdf-lib for assertions. */
export function loadPdf(bytes: Uint8Array, password?: string): Promise<PDFDocument> {
  return PDFDocument.load(bytes, {
    updateMetadata: false,
    ...(password === undefined ? {} : { password }),
  });
}

/**
 * Pages for render tests: overlapping opaque and translucent shapes, text, a rotated page and a
 * cropped page with a filled form field. Small pages, so golden images stay a few kB.
 */
export async function renderTestPdf(): Promise<Uint8Array<ArrayBuffer>> {
  const doc = await PDFDocument.create({ updateMetadata: false });
  doc.setCreationDate(FIXED_DATE);
  doc.setModificationDate(FIXED_DATE);
  const font = await doc.embedFont(StandardFonts.HelveticaBold);
  const draw = (page: PDFPage, dx = 0, dy = 0): void => {
    page.drawRectangle({
      x: dx + 10,
      y: dy + 10,
      width: 90,
      height: 60,
      color: rgb(0.9, 0.1, 0.1),
    });
    page.drawRectangle({
      x: dx + 60,
      y: dy + 40,
      width: 90,
      height: 60,
      color: rgb(0.1, 0.2, 0.9),
      opacity: 0.5,
    });
    page.drawCircle({ x: dx + 160, y: dy + 30, size: 20, color: rgb(0.1, 0.7, 0.2) });
    page.drawLine({
      start: { x: dx + 10, y: dy + 140 },
      end: { x: dx + 190, y: dy + 110 },
      thickness: 3,
      color: rgb(0, 0, 0),
    });
    page.drawText('Bastion 42', { x: dx + 20, y: dy + 115, size: 18, font, color: rgb(0, 0, 0) });
  };
  draw(doc.addPage([200, 150]));
  const rotated = doc.addPage([200, 150]);
  draw(rotated);
  rotated.setRotation(degrees(90));
  const cropped = doc.addPage([300, 300]);
  draw(cropped, 50, 50);
  cropped.setCropBox(40, 40, 220, 170);
  const field = doc.getForm().createTextField('name');
  field.setText('Field');
  field.addToPage(cropped, { x: 150, y: 175, width: 100, height: 30, font });
  return doc.save({ useObjectStreams: false, updateFieldAppearances: true });
}

/**
 * Copy of a JPEG with an EXIF APP1 segment holding only an orientation tag (1–8), as cameras and
 * phones write it.
 */
export function withExifOrientation(
  jpeg: Uint8Array,
  orientation: number,
): Uint8Array<ArrayBuffer> {
  if (jpeg[0] !== 0xff || jpeg[1] !== 0xd8) throw new TypeError('Not a JPEG file');
  // "Exif\0\0", big-endian TIFF header, IFD0 with one SHORT entry (0x0112), no next IFD.
  const tiff = [
    0x4d,
    0x4d,
    0x00,
    0x2a,
    0x00,
    0x00,
    0x00,
    0x08,
    0x00,
    0x01,
    0x01,
    0x12,
    0x00,
    0x03,
    0x00,
    0x00,
    0x00,
    0x01,
    0x00,
    orientation,
    0x00,
    0x00,
    0x00,
    0x00,
    0x00,
    0x00,
  ];
  const payload = [0x45, 0x78, 0x69, 0x66, 0x00, 0x00, ...tiff];
  const length = payload.length + 2;
  const segment = [0xff, 0xe1, length >> 8, length & 0xff, ...payload];
  const out = new Uint8Array(jpeg.length + segment.length);
  out.set(jpeg.subarray(0, 2));
  out.set(segment, 2);
  out.set(jpeg.subarray(2), 2 + segment.length);
  return out;
}
