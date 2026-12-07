/**
 * Sample PDFs generated on the fly with pdf-lib: no third-party file, nothing to license, and
 * byte-identical on every run (fixed dates, no generated ids).
 */
import type { PDFRef } from '@cantoo/pdf-lib';
import {
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFString,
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
  if (options.bookmarks && options.bookmarks.length > 0) addBookmarks(doc, options.bookmarks);
  if (options.fields) {
    const form = doc.getForm();
    for (const field of options.fields) {
      const page = doc.getPage(field.page - 1);
      form.createTextField(field.name).addToPage(page, { x: 72, y: 600, width: 200, height: 24 });
    }
  }
  return doc;
}

function addBookmarks(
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
  passwords: { readonly userPassword?: string; readonly ownerPassword: string },
  options: SamplePdfOptions = {},
): Promise<Uint8Array<ArrayBuffer>> {
  const doc = await build(options);
  doc.encrypt({
    ownerPassword: passwords.ownerPassword,
    ...(passwords.userPassword === undefined ? {} : { userPassword: passwords.userPassword }),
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
