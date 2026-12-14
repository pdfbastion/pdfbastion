/**
 * Reads what is left of a file that PDFium refuses, for `repair()`: mostly one cut before its end,
 * which has lost its cross-reference table and its trailer. pdf-lib reads the objects one after
 * the other and finds the catalog among them.
 */
import { PDFArray, PDFDict, type PDFDocument, PDFPageLeaf, PDFPageTree } from '@cantoo/pdf-lib';

import { PdfBastionError } from '../../errors.ts';
import { pdfLibAdapter } from './adapter.ts';
import { pageContentBytes } from './content-stream.ts';
import type { PdfLibDocument } from './document.ts';
import { name, nameOf, numberOf } from './objects.ts';

/** @internal */
export interface Rescued {
  /** A complete PDF. */
  readonly bytes: Uint8Array;
  readonly pages: number;
  /** Number of pages the file says it has; at least `pages`. */
  readonly expected: number;
}

const ENDOBJ = [...'endobj'].map((c) => c.charCodeAt(0));

/** The file up to its last whole object: what follows may be half a trailer. */
function wholeObjects(bytes: Uint8Array): Uint8Array {
  for (let at = bytes.length - ENDOBJ.length; at >= 0; at -= 1) {
    if (ENDOBJ.every((code, i) => bytes[at + i] === code)) {
      return bytes.subarray(0, at + ENDOBJ.length);
    }
  }
  return bytes;
}

async function read(bytes: Uint8Array): Promise<PdfLibDocument> {
  const options = { incremental: false };
  try {
    return await pdfLibAdapter.open(bytes, options);
  } catch (error) {
    const whole = wholeObjects(bytes);
    if (whole.length === bytes.length) throw error;
    return pdfLibAdapter.open(whole, options);
  }
}

/** The trailer says that a file is encrypted. Without it, the dictionary it points to still does. */
function hasEncryption(pdf: PDFDocument): boolean {
  return pdf.context
    .enumerateIndirectObjects()
    .some(
      ([, object]) =>
        object instanceof PDFDict &&
        nameOf(pdf.context, object.get(name('Filter'))) === 'Standard' &&
        object.has(name('O')) &&
        object.has(name('U')),
    );
}

/** Drop the pages that are lost from the page tree, and count those that are left. */
function pruneTree(tree: PDFPageTree, seen = new Set<PDFPageTree>()): number {
  if (seen.has(tree)) return 0;
  seen.add(tree);
  const { context } = tree;
  const kids = context.lookupMaybe(tree.get(name('Kids')), PDFArray);
  const left = context.obj([]);
  let count = 0;
  for (const ref of kids?.asArray() ?? []) {
    const kid = context.lookup(ref);
    const pages =
      kid instanceof PDFPageTree ? pruneTree(kid, seen) : kid instanceof PDFPageLeaf ? 1 : 0;
    if (pages > 0) left.push(ref);
    count += pages;
  }
  tree.set(name('Kids'), left);
  tree.set(name('Count'), context.obj(count));
  return count;
}

/** Page content is text: mostly printable, where encrypted bytes are not. */
function looksLikeContent(bytes: Uint8Array): boolean {
  const head = bytes.subarray(0, 1024);
  const spaces = head.filter((b) => b === 0x20 || b === 9 || b === 10 || b === 13).length;
  const printable = head.filter((b) => b > 0x20 && b < 0x7f).length;
  return printable > 0 && printable + spaces >= head.length * 0.6;
}

/**
 * Whether the content of a page can be read, when there is any. It cannot in an encrypted file
 * that also lost its encryption dictionary, nor when the cut took all of it: the pages would come
 * out blank, or as noise.
 */
function hasReadableContent(pdf: PDFDocument): boolean {
  const pages = pdf.getPages().filter((page) => page.node.has(name('Contents')));
  return (
    pages.length === 0 ||
    pages.some((page) => {
      const bytes = pageContentBytes(page);
      return bytes !== undefined && looksLikeContent(bytes);
    })
  );
}

function fail(message: string, cause?: unknown): PdfBastionError {
  return new PdfBastionError('CORRUPT_FILE', message, cause === undefined ? {} : { cause });
}

/** Fails with `CORRUPT_FILE` when no page can be read. @internal */
export async function rescue(bytes: Uint8Array): Promise<Rescued> {
  try {
    return await rebuild(bytes);
  } catch (cause) {
    // pdf-lib throws errors of its own when a part it counts on is missing, such as the page tree.
    throw cause instanceof PdfBastionError
      ? cause
      : fail('No page of the file can be read.', cause);
  }
}

async function rebuild(bytes: Uint8Array): Promise<Rescued> {
  const doc = await read(bytes);
  const { pdf } = doc;
  if (doc.encryption || hasEncryption(pdf)) {
    throw fail('The file is encrypted and damaged: what is left of it cannot be decrypted.');
  }
  const tree = pdf.catalog.Pages();
  const declared = numberOf(pdf.context, tree.get(name('Count'))) ?? 0;
  const pages = pruneTree(tree);
  if (pages === 0 || !hasReadableContent(pdf)) throw fail('No page of the file can be read.');
  const saved = await pdfLibAdapter.save(doc, {
    deterministic: true,
    keepJavaScript: true,
    incremental: false,
  });
  return { bytes: saved, pages, expected: Math.max(pages, declared) };
}
