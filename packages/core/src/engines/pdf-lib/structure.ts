/**
 * Document structure on pdf-lib: links (`addLink`), the outline (`setBookmarks`) and embedded files
 * (`addAttachment`, `removeAttachments`).
 */
import {
  type PDFDict,
  PDFHexString,
  type PDFDocument,
  PDFNumber,
  type PDFObject,
  type PDFRef,
  PDFString,
} from '@cantoo/pdf-lib';

import { PdfBastionError } from '../../errors.ts';
import type { CoreArgs, JsonBookmark } from '../../operations/core-schemas.ts';
import { pageIndex } from '../../runtime/pages.ts';
import type { PdfLibDocument } from './document.ts';
import { pageFrame, userBounds } from './draw.ts';
import { arrayOf, dictOf, name } from './objects.ts';
import { attachmentEntries } from './reads.ts';

/**
 * Adds a link without a border over an area of a page.
 *
 * @internal
 */
export function addLink(pdf: PDFDocument, args: CoreArgs<'addLink'>): void {
  const { context } = pdf;
  const pages = pdf.getPages();
  const page = pdf.getPage(pageIndex(args.page, pages.length));
  const { x, y, width, height } = args.area;
  const rect = userBounds(pageFrame(page), [
    { x, y },
    { x: x + width, y: y + height },
  ]);
  const link = context.obj({
    Type: 'Annot',
    Subtype: 'Link',
    Rect: [rect.left, rect.bottom, rect.right, rect.top],
    Border: [0, 0, 0],
    // Printed: some readers hide what is not.
    F: 4,
    P: page.ref,
  });
  if ('url' in args.to) {
    link.set(name('A'), webAction(pdf, args.to.url));
  } else {
    const target = pdf.getPage(pageIndex(args.to.page, pages.length));
    link.set(name('Dest'), context.obj([target.ref, 'Fit']));
  }
  // A new array: copies of a page may share theirs.
  const annots = arrayOf(context, page.node.get(name('Annots')))?.asArray() ?? [];
  page.node.set(name('Annots'), context.obj([...annots, context.register(link)]));
}

/**
 * The action of a link to an address, which must be absolute. PDF wants ASCII here: accents and
 * international domain names are encoded.
 *
 * @internal
 */
export function webAction(pdf: PDFDocument, url: string): PDFDict {
  const action = pdf.context.obj({ S: 'URI' });
  action.set(name('URI'), PDFString.of(escapeLiteral(new URL(url).href)));
  return action;
}

const escapeLiteral = (text: string): string => text.replace(/[\\()]/g, '\\$&');

/** Deepest outline accepted: readers stop well before. */
const MAX_DEPTH = 32;

/**
 * Replaces the outline. Each bookmark opens its page fitted in the window; items are written
 * open. An empty list removes the outline.
 *
 * @internal
 */
export function setBookmarks(pdf: PDFDocument, bookmarks: readonly JsonBookmark[]): void {
  const context = pdf.context;
  const pages = pdf.getPages();
  pdf.catalog.delete(name('Outlines'));
  if (bookmarks.length === 0) return;

  /** Writes the items under `parent`; returns their references. */
  const write = (items: readonly JsonBookmark[], parent: PDFRef, depth: number): PDFRef[] => {
    if (depth > MAX_DEPTH) {
      throw new PdfBastionError(
        'INVALID_ARGUMENT',
        `Bookmarks are nested more than ${MAX_DEPTH} levels deep.`,
      );
    }
    const refs = items.map(() => context.nextRef());
    items.forEach((item, i) => {
      const page = pages[item.page - 1];
      if (!page) {
        throw new PdfBastionError(
          'INVALID_ARGUMENT',
          `Bookmark "${item.title}" points to page ${item.page}, but the document has ${pages.length} pages.`,
          { details: { page: item.page, pageCount: pages.length } },
        );
      }
      const ref = refs[i] as PDFRef;
      const dict = context.obj({});
      dict.set(name('Title'), PDFHexString.fromText(item.title));
      dict.set(name('Parent'), parent);
      dict.set(name('Dest'), context.obj([page.ref, 'Fit']));
      const prev = refs[i - 1];
      const next = refs[i + 1];
      if (prev) dict.set(name('Prev'), prev);
      if (next) dict.set(name('Next'), next);
      const children = item.children ?? [];
      if (children.length > 0) {
        const kids = write(children, ref, depth + 1);
        dict.set(name('First'), kids[0] as PDFRef);
        dict.set(name('Last'), kids.at(-1) as PDFRef);
        dict.set(name('Count'), PDFNumber.of(countAll(children)));
      }
      context.assign(ref, dict);
    });
    return refs;
  };
  const rootRef = context.nextRef();
  const top = write(bookmarks, rootRef, 1);
  const root = context.obj({ Type: 'Outlines' });
  root.set(name('First'), top[0] as PDFRef);
  root.set(name('Last'), top.at(-1) as PDFRef);
  root.set(name('Count'), PDFNumber.of(countAll(bookmarks)));
  context.assign(rootRef, root);
  pdf.catalog.set(name('Outlines'), rootRef);
}

function countAll(items: readonly JsonBookmark[]): number {
  return items.reduce((sum, item) => sum + 1 + countAll(item.children ?? []), 0);
}

/** Rewrites the embedded-files name tree as one sorted leaf. */
function writeEmbeddedFiles(
  pdf: PDFDocument,
  entries: readonly { key: string; value: PDFObject }[],
): void {
  const context = pdf.context;
  const names = dictOf(context, pdf.catalog.get(name('Names')));
  if (entries.length === 0) {
    names?.delete(name('EmbeddedFiles'));
    return;
  }
  const sorted = [...entries].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  const array = context.obj([]);
  for (const entry of sorted) {
    array.push(PDFHexString.fromText(entry.key));
    array.push(entry.value);
  }
  const tree = context.obj({});
  tree.set(name('Names'), array);
  if (names) names.set(name('EmbeddedFiles'), context.register(tree));
  else pdf.catalog.set(name('Names'), context.obj({ EmbeddedFiles: context.register(tree) }));
}

/**
 * Embeds a file. An attachment with the same name is replaced.
 *
 * @internal
 */
export async function addAttachment(
  doc: PdfLibDocument,
  bytes: Uint8Array,
  options: { name: string; description?: string | undefined; mimeType?: string | undefined },
): Promise<void> {
  const { pdf } = doc;
  await pdf.flush();
  const entries = attachmentEntries(pdf);
  const others = entries.filter((entry) => entry.name !== options.name);
  if (others.length !== entries.length) writeEmbeddedFiles(pdf, others);
  await pdf.attach(bytes, options.name, {
    ...(options.mimeType === undefined ? {} : { mimeType: options.mimeType }),
    ...(options.description === undefined ? {} : { description: options.description }),
  });
  await pdf.flush();
}

/**
 * Removes the named attachments, or all of them. An unknown name is an error, so a typo does not
 * leave a file in the document.
 *
 * @internal
 */
export async function removeAttachments(
  doc: PdfLibDocument,
  names: readonly string[] | undefined,
): Promise<void> {
  const { pdf } = doc;
  await pdf.flush();
  const entries = attachmentEntries(pdf);
  if (names) {
    const known = new Set(entries.map((entry) => entry.name));
    const unknown = names.filter((n) => !known.has(n));
    if (unknown.length > 0) {
      throw new PdfBastionError(
        'INVALID_ARGUMENT',
        `There is no attachment named ${unknown.map((n) => `"${n}"`).join(', ')}.`,
        { details: { names: unknown, attachments: [...known] } },
      );
    }
  }
  const drop = names ? new Set(names) : undefined;
  writeEmbeddedFiles(
    pdf,
    entries.filter((entry) => drop !== undefined && !drop.has(entry.name)),
  );
}
