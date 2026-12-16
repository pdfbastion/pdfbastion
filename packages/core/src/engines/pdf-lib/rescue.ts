/**
 * Reads what is left of a file that PDFium refuses, for `repair()`: mostly one cut before its end,
 * which has lost its cross-reference table and its trailer. pdf-lib reads the objects one after
 * the other and finds the catalog among them.
 *
 * Many programs write the catalog and the page tree last. When they are lost, the pages are found
 * one by one: each one names the node of the tree it belongs to.
 */
import {
  PDFArray,
  PDFCatalog,
  PDFDict,
  type PDFContext,
  type PDFDocument,
  type PDFObject,
  PDFPageLeaf,
  PDFPageTree,
  PDFRef,
} from '@cantoo/pdf-lib';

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
  /** Number of pages the file says it has, at least `pages`; undefined when that is lost. */
  readonly expected: number | undefined;
  /** The file no longer says in which order its pages are: `bytes` has them as they were found. */
  readonly orderLost: boolean;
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

/** Pages and nodes of the page tree, by the reference of the node they say they belong to. */
type Orphans = ReadonlyMap<string, readonly PDFRef[]>;

const isPageOrTree = (object: PDFObject | undefined): object is PDFPageLeaf | PDFPageTree =>
  object instanceof PDFPageLeaf || object instanceof PDFPageTree;

const hasKids = (tree: PDFPageTree): boolean =>
  tree.context.lookup(tree.get(name('Kids'))) instanceof PDFArray;

/** What belongs to a node that is lost, by object number: the order most programs write pages in. */
function findOrphans(context: PDFContext): Orphans {
  const orphans = new Map<string, PDFRef[]>();
  for (const [ref, object] of context.enumerateIndirectObjects()) {
    if (!isPageOrTree(object)) continue;
    const parent = object.get(name('Parent'));
    const owner = context.lookup(parent);
    // A node that lost the list of its pages is of no more use than a lost node.
    if (owner instanceof PDFPageTree && hasKids(owner)) continue;
    const key = parent instanceof PDFRef ? parent.toString() : '';
    const group = orphans.get(key);
    if (group) group.push(ref);
    else orphans.set(key, [ref]);
  }
  return orphans;
}

/** The dictionary that starts a linearized file, whose first page has a number of its own. */
function linearization(context: PDFContext): { first?: number; pages?: number } {
  for (const [, object] of context.enumerateIndirectObjects()) {
    if (!(object instanceof PDFDict) || !object.has(name('Linearized'))) continue;
    const first = numberOf(context, object.get(name('O')));
    const pages = numberOf(context, object.get(name('N')));
    return { ...(first === undefined ? {} : { first }), ...(pages === undefined ? {} : { pages }) };
  }
  return {};
}

/** The page tree: the one of the file when its root is left, or a new one. */
function pageTree(pdf: PDFDocument, orphans: Orphans): { tree: PDFPageTree; isNew: boolean } {
  const { context } = pdf;
  // Without a catalog, pdf-lib leaves `catalog` undefined, whatever its type says.
  const known = pdf.catalog as PDFCatalog | undefined;
  const catalog = known instanceof PDFCatalog ? known : undefined;
  let root: PDFObject | undefined = catalog?.get(name('Pages'));
  let isNew = false;
  if (!(context.lookup(root) instanceof PDFPageTree)) {
    const count = (ref: PDFRef): number =>
      numberOf(context, context.lookup(ref, PDFDict).get(name('Count'))) ?? 0;
    const [top] = (orphans.get('') ?? [])
      .filter((ref) => context.lookup(ref) instanceof PDFPageTree)
      .sort((a, b) => count(b) - count(a));
    root = top;
    if (!root) {
      const { first } = linearization(context);
      const rank = (ref: PDFRef): number => (ref.objectNumber === first ? -1 : ref.objectNumber);
      const kids = [...orphans.values()].flat().sort((a, b) => rank(a) - rank(b));
      const tree = PDFPageTree.withContext(context);
      tree.set(name('Kids'), context.obj(kids));
      root = context.register(tree);
      isNew = true;
    }
  }
  if (catalog) catalog.set(name('Pages'), root as PDFRef);
  else {
    const made = PDFCatalog.withContextAndPages(context, root as PDFRef);
    context.trailerInfo.Root = context.register(made);
    Object.assign(pdf, { catalog: made });
  }
  return { tree: context.lookup(root, PDFDict) as PDFPageTree, isNew };
}

/**
 * Drop what is lost from the page tree. The pages of a lost node take its place. Returns the number
 * of pages left, and whether the order of some is a guess.
 */
function mendTree(
  tree: PDFPageTree,
  ref: PDFRef,
  orphans: Orphans,
  seen = new Set<string>(),
): { pages: number; guessed: boolean } {
  const { context } = tree;
  const left = context.obj([]);
  let pages = 0;
  let guessed = false;
  const add = (kidRef: PDFObject): void => {
    if (!(kidRef instanceof PDFRef) || seen.has(kidRef.toString())) return;
    seen.add(kidRef.toString());
    const kid = context.lookup(kidRef);
    if (kid === undefined) {
      const found = orphans.get(kidRef.toString()) ?? [];
      if (found.length > 1) guessed = true;
      found.forEach(add);
      return;
    }
    if (!isPageOrTree(kid)) return;
    const inside =
      kid instanceof PDFPageTree ? mendTree(kid, kidRef, orphans, seen) : { pages: 1, guessed };
    if (inside.pages === 0) return;
    kid.set(name('Parent'), ref);
    left.push(kidRef);
    pages += inside.pages;
    guessed ||= inside.guessed;
  };
  const kids = context.lookup(tree.get(name('Kids')));
  if (kids instanceof PDFArray) kids.asArray().forEach(add);
  else {
    const found = orphans.get(ref.toString()) ?? [];
    if (found.length > 1) guessed = true;
    found.forEach(add);
  }
  tree.set(name('Kids'), left);
  tree.set(name('Count'), context.obj(pages));
  return { pages, guessed };
}

/** A4 and Letter both fit in it: nothing is cut from a page whose size is lost. */
const UNKNOWN_SIZE = [0, 0, 612, 842];

/** The size of a page may have been in a node that is lost. */
function giveSizes(pdf: PDFDocument): void {
  const { context } = pdf;
  for (const { node } of pdf.getPages()) {
    const box = context.lookup(node.getInheritableAttribute(name('MediaBox')));
    if (!(box instanceof PDFArray)) node.set(name('MediaBox'), context.obj(UNKNOWN_SIZE));
  }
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
  const { context } = pdf;
  const { pages: announced = 0 } = linearization(context);
  const orphans = findOrphans(context);
  const { tree, isNew } = pageTree(pdf, orphans);
  const declared = numberOf(context, tree.get(name('Count'))) ?? 0;
  const { pages, guessed } = mendTree(tree, pdf.catalog.get(name('Pages')) as PDFRef, orphans);
  if (pages === 0) throw fail('No page of the file can be read.');
  giveSizes(pdf);
  if (!hasReadableContent(pdf)) throw fail('No page of the file can be read.');
  const saved = await pdfLibAdapter.save(doc, {
    deterministic: true,
    keepJavaScript: true,
    incremental: false,
  });
  return {
    bytes: saved,
    pages,
    expected: isNew && announced === 0 ? undefined : Math.max(pages, declared, announced),
    orderLost: guessed || (isNew && pages > 1),
  };
}
