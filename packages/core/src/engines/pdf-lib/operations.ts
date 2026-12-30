/**
 * Implementations of the core page operations on pdf-lib. Arguments were validated by the
 * schemas in `operations/core-schemas.ts`.
 */
import {
  degrees,
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFPage,
  PDFPageLeaf,
  PDFRef,
  type PDFObject,
  PDFString,
} from '@cantoo/pdf-lib';

import type {
  OperationContext,
  OperationImplementation,
  OperationOutput,
} from '../../api/plugin.ts';
import { PdfBastionError } from '../../errors.ts';
import { takeBlankPages } from '../../runtime/blank-pages.ts';
import type { CoreArgs, CoreOp } from '../../operations/core-schemas.ts';
import { pageIndex, resolvePages } from '../../runtime/pages.ts';
import { pageSizePoints } from '../page-sizes.ts';
import type { PdfLibDocument } from './document.ts';
import { normalizedRotation } from './info.ts';
import { scanJavaScript } from './javascript.ts';
import { arrayOf, dictOf, name, nameOf } from './objects.ts';
import { appendOutline, copyOutline, pruneOutline, readOutline, setOutline } from './outline.ts';
import {
  addImage,
  addShape,
  addText,
  bates,
  headerFooter,
  pageNumbers,
  watermark,
} from './content.ts';
import { fromImages } from './from-images.ts';
import { booklet, nUp } from './imposition.ts';
import { crop, resize } from './page-boxes.ts';
import { setLayers } from './layers.ts';
import {
  defaultLabels,
  EMPTY_LABEL,
  type PageLabel,
  readPageLabels,
  setPageLabels,
  writePageLabels,
} from './page-labels.ts';
import { dropRemovedPageReferences, importPages } from './pages.ts';
import { addAttachment, addLink, removeAttachments, setBookmarks } from './structure.ts';

type Context = OperationContext<PdfLibDocument>;

function implementation<K extends CoreOp>(
  run: (
    ctx: Context,
    args: CoreArgs<K>,
  ) => Promise<void | readonly OperationOutput<PdfLibDocument>[]>,
): OperationImplementation {
  return { run: (ctx, args) => run(ctx as Context, args as CoreArgs<K>) };
}

/** Copy inherited page attributes onto the page itself before moving it in the page tree. */
function materializeInherited(leaf: PDFPageLeaf): void {
  for (const key of PDFPageLeaf.InheritableEntries) {
    const entry = PDFName.of(key);
    const value = leaf.getInheritableAttribute(entry);
    if (value !== undefined && !leaf.has(entry)) leaf.set(entry, value);
  }
}

function removeIndexes(pdf: PDFDocument, indexes: readonly number[]): void {
  const labels = readPageLabels(pdf);
  for (const index of [...indexes].sort((a, b) => b - a)) pdf.removePage(index);
  if (labels) {
    const removed = new Set(indexes);
    writePageLabels(
      pdf,
      labels.filter((_, index) => !removed.has(index)),
    );
  }
  dropRemovedPageReferences(pdf);
}

function displayedSize(page: PDFPage): [number, number] {
  const box = page.getCropBox();
  const rotation = normalizedRotation(page.getRotation().angle);
  return rotation === 90 || rotation === 270 ? [box.height, box.width] : [box.width, box.height];
}

/** Insertion index for "after page N" (0 = before the first page, negative from the end). */
function afterIndex(after: number, pageCount: number): number {
  if (after === 0) return 0;
  return pageIndex(after, pageCount) + 1;
}

// ─── merge ─────────────────────────────────────────────────────────────────────────────────

const merge = implementation<'merge'>(async (ctx, args) => {
  const dst = ctx.doc.pdf;
  const count = dst.getPageCount();
  let at =
    args.at === undefined || args.at === 'end'
      ? count
      : args.at === 'start'
        ? 0
        : afterIndex(args.at.after, count);
  let labels = readPageLabels(dst);
  for (const [i, ref] of args.inputs.entries()) {
    const src = await ctx.openInput(ref);
    if (src.encryption) {
      ctx.warn(
        'ENCRYPTION_REMOVED',
        `Merged input "${ref.$input}" was encrypted; its pages are not encrypted in the result.`,
      );
    }
    const indexes = Array.from({ length: src.pdf.getPageCount() }, (_, n) => n);
    const added = readPageLabels(src.pdf);
    if (labels || added) {
      // A file without labels keeps the numbers readers show for it: 1, 2, 3…
      labels ??= defaultLabels(dst.getPageCount());
      labels.splice(at, 0, ...(added ?? defaultLabels(indexes.length)));
    }
    const { pages, copier } = await importPages(dst, src.pdf, indexes, ctx.warn);
    pages.forEach((page, n) => dst.insertPage(at + n, page));
    const first = pages[0];
    if (args.bookmarks !== false && first) {
      const outline = copyOutline(dst, src.pdf, copier);
      if (outline)
        appendOutline(dst, outline, ctx.inputName(ref) ?? `Document ${i + 2}`, first.ref);
    }
    at += pages.length;
  }
  if (labels) writePageLabels(dst, labels);
});

// ─── split ─────────────────────────────────────────────────────────────────────────────────

/** The labels of the pages at `indexes`, in that order. */
function pick(labels: readonly PageLabel[], indexes: readonly number[]): PageLabel[] {
  return indexes.map((index) => labels[index] ?? EMPTY_LABEL);
}

interface Part {
  readonly indexes: readonly number[];
}

async function buildPart(
  source: PdfLibDocument,
  indexes: readonly number[],
  warn: Context['warn'],
): Promise<PdfLibDocument> {
  const pdf = await PDFDocument.create({ updateMetadata: false });
  const { pages, copier } = await importPages(pdf, source.pdf, indexes, warn);
  for (const page of pages) pdf.addPage(page);
  const labels = readPageLabels(source.pdf);
  if (labels) writePageLabels(pdf, pick(labels, indexes));
  const info = source.pdf.context.trailerInfo.Info;
  if (info) pdf.context.trailerInfo.Info = copier.copy(info);
  const lang = source.pdf.catalog.get(name('Lang'));
  if (lang) pdf.catalog.set(name('Lang'), copier.copy(lang));
  const outline = copyOutline(pdf, source.pdf, copier);
  if (outline) {
    setOutline(pdf, outline);
    pruneOutline(pdf);
  }
  return {
    pdf,
    encryption: null,
    incremental: false,
    modificationDateSet: source.modificationDateSet,
  };
}

async function partSize(source: PdfLibDocument, indexes: readonly number[]): Promise<number> {
  const part = await buildPart(source, indexes, () => undefined);
  return (await part.pdf.save({ useObjectStreams: true, updateFieldAppearances: false }))
    .byteLength;
}

async function partsBySize(ctx: Context, maxBytes: number): Promise<Part[]> {
  const count = ctx.doc.pdf.getPageCount();
  const sizes: number[] = [];
  for (let i = 0; i < count; i += 1) {
    if (ctx.signal.aborted) return [];
    sizes.push(await partSize(ctx.doc, [i]));
  }
  // Greedy on per-page sizes (an over-estimate: shared fonts are counted once per page), then
  // check the real size of each part and halve the ones that are still too large.
  const parts: number[][] = [];
  let current: number[] = [];
  let total = 0;
  sizes.forEach((size, i) => {
    if (current.length > 0 && total + size > maxBytes) {
      parts.push(current);
      current = [];
      total = 0;
    }
    current.push(i);
    total += size;
  });
  if (current.length > 0) parts.push(current);
  const checked: Part[] = [];
  const check = async (indexes: number[]): Promise<void> => {
    const size =
      indexes.length === 1 ? (sizes[indexes[0] ?? 0] ?? 0) : await partSize(ctx.doc, indexes);
    if (size <= maxBytes) {
      checked.push({ indexes });
      return;
    }
    if (indexes.length === 1) {
      ctx.warn(
        'PART_TOO_LARGE',
        `Page ${(indexes[0] ?? 0) + 1} alone is ${size} bytes, above maxBytes (${maxBytes}).`,
        (indexes[0] ?? 0) + 1,
      );
      checked.push({ indexes });
      return;
    }
    const middle = Math.ceil(indexes.length / 2);
    await check(indexes.slice(0, middle));
    await check(indexes.slice(middle));
  };
  for (const part of parts) await check(part);
  return checked;
}

function partsByBookmarks(ctx: Context, level: number): Part[] {
  const count = ctx.doc.pdf.getPageCount();
  const starts = new Set<number>([0]);
  const entries = readOutline(ctx.doc.pdf, level);
  for (const entry of entries) if (entry.pageIndex !== undefined) starts.add(entry.pageIndex);
  if (entries.length === 0)
    ctx.warn('NO_BOOKMARKS', 'The document has no bookmarks: it was not split.');
  const sorted = [...starts].sort((a, b) => a - b);
  return sorted.map((start, i) => {
    const end = (sorted[i + 1] ?? count) - 1;
    return { indexes: Array.from({ length: end - start + 1 }, (_, n) => start + n) };
  });
}

function safeFileName(value: string): string {
  // eslint-disable-next-line no-control-regex -- control characters are not allowed in file names
  const cleaned = value.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim();
  return cleaned === '' || cleaned === '.' || cleaned === '..' ? 'document' : cleaned;
}

const split = implementation<'split'>(async (ctx, args) => {
  const count = ctx.doc.pdf.getPageCount();
  let parts: Part[];
  if ('ranges' in args) {
    parts = args.ranges.map((selection) => ({ indexes: resolvePages(selection, count) }));
  } else if ('every' in args) {
    parts = [];
    for (let start = 0; start < count; start += args.every) {
      parts.push({
        indexes: Array.from({ length: Math.min(args.every, count - start) }, (_, n) => start + n),
      });
    }
  } else if ('maxBytes' in args) {
    parts = await partsBySize(ctx, args.maxBytes);
  } else {
    parts = partsByBookmarks(ctx, args.byBookmarks.level ?? 1);
  }
  const template = args.fileName ?? '{name}-{index}';
  const used = new Set<string>();
  const outputs: OperationOutput<PdfLibDocument>[] = [];
  for (const [i, part] of parts.entries()) {
    if (ctx.signal.aborted) break;
    const from = (part.indexes[0] ?? 0) + 1;
    const to = (part.indexes.at(-1) ?? 0) + 1;
    let fileName = safeFileName(
      template
        .replaceAll('{name}', ctx.name ?? 'document')
        .replaceAll('{index}', String(i + 1))
        .replaceAll('{from}', String(from))
        .replaceAll('{to}', String(to)),
    );
    const base = fileName;
    for (let n = 2; used.has(fileName); n += 1) fileName = `${base}-${n}`;
    used.add(fileName);
    outputs.push({ name: fileName, doc: await buildPart(ctx.doc, part.indexes, ctx.warn) });
  }
  // Scripts of the document itself stay with none of the parts; those of fields follow them, and
  // the save deals with them.
  const scripted = (doc: PdfLibDocument): boolean => scanJavaScript(doc.pdf, false);
  if (scripted(ctx.doc) && !outputs.some((part) => scripted(part.doc))) {
    ctx.warn('JAVASCRIPT_REMOVED', 'The parts do not have the JavaScript of the document.');
  }
  return outputs;
});

// ─── page structure ──────────────────────────────────────────────────────────────────────────

const extractPages = implementation<'extractPages'>((ctx, args) => {
  const count = ctx.doc.pdf.getPageCount();
  const keep = new Set(resolvePages(args.pages, count));
  removeIndexes(
    ctx.doc.pdf,
    Array.from({ length: count }, (_, i) => i).filter((i) => !keep.has(i)),
  );
  return Promise.resolve();
});

const removePages = implementation<'removePages'>((ctx, args) => {
  const count = ctx.doc.pdf.getPageCount();
  const remove = resolvePages(args.pages, count);
  if (remove.length === count) {
    throw new PdfBastionError('INVALID_ARGUMENT', 'removePages() cannot remove every page.', {
      details: { pageCount: count },
    });
  }
  removeIndexes(ctx.doc.pdf, remove);
  return Promise.resolve();
});

/** The blank pages are already found, by PDFium (see `engines/pdfium/blank.ts`). */
const removeBlankPages = implementation<'removeBlankPages'>((ctx, args) => {
  const blank = takeBlankPages(args);
  if (blank.length > 0) removeIndexes(ctx.doc.pdf, blank);
  return Promise.resolve();
});

const reorder = implementation<'reorder'>((ctx, args) => {
  const pdf = ctx.doc.pdf;
  const count = pdf.getPageCount();
  const order = args.order.map((page) => pageIndex(page, count));
  if (order.length !== count || new Set(order).size !== count) {
    throw new PdfBastionError(
      'INVALID_ARGUMENT',
      `reorder() needs every page exactly once (${count} pages); use extractPages() or removePages() to drop pages.`,
      { details: { pageCount: count, orderLength: order.length } },
    );
  }
  const labels = readPageLabels(pdf);
  if (labels) writePageLabels(pdf, pick(labels, order));
  const pages = pdf.getPages();
  for (const page of pages) materializeInherited(page.node);
  // Rebuild the page tree as one flat node in the new order (intermediate nodes become
  // unreachable and are not written). pdf-lib cannot reorder in place: inserting into an
  // emptied tree fails and a page listed twice confuses removal.
  const rootRef = pdf.catalog.get(name('Pages'));
  if (!(rootRef instanceof PDFRef))
    throw new PdfBastionError('CORRUPT_FILE', 'The page tree root is not an indirect object.');
  const root = pdf.catalog.Pages();
  root.set(name('Kids'), pdf.context.obj(order.map((from) => pages[from]?.ref ?? rootRef)));
  root.set(name('Count'), PDFNumber.of(count));
  for (const page of pages) page.node.setParent(rootRef);
  // The page list is cached by pdf-lib and only refreshed by its own insert/remove methods.
  (pdf as unknown as { pageCache: { invalidate(): void } }).pageCache.invalidate();
  return Promise.resolve();
});

const rotate = implementation<'rotate'>((ctx, args) => {
  const pages = ctx.doc.pdf.getPages();
  for (const index of resolvePages(args.pages ?? 'all', pages.length)) {
    const page = pages[index];
    if (page)
      page.setRotation(degrees(normalizedRotation(page.getRotation().angle + args.degrees)));
  }
  return Promise.resolve();
});

const duplicate = implementation<'duplicate'>((ctx, args) => {
  const pdf = ctx.doc.pdf;
  const context = pdf.context;
  const pages = pdf.getPages();
  const copies = args.copies ?? 1;
  const labels = readPageLabels(pdf);
  let skippedWidgets = false;
  for (const index of resolvePages(args.pages, pages.length).reverse()) {
    const original = pages[index];
    if (!original) continue;
    for (let c = 0; c < copies; c += 1) {
      const leaf = original.node.clone();
      for (const key of PDFPageLeaf.InheritableEntries) {
        const value = original.node.getInheritableAttribute(PDFName.of(key));
        if (value !== undefined && !leaf.has(PDFName.of(key))) leaf.set(PDFName.of(key), value);
      }
      // Drawing on a page adds to this list: shared, it would also draw on the copy.
      const contents = arrayOf(context, original.node.get(name('Contents')));
      if (contents) leaf.set(name('Contents'), contents.clone(context));
      const ref = context.register(leaf);
      const annots = arrayOf(context, original.node.get(name('Annots')));
      if (annots) {
        const copied: PDFObject[] = [];
        for (let i = 0; i < annots.size(); i += 1) {
          const annot = dictOf(context, annots.get(i));
          if (!annot) continue;
          if (nameOf(context, annot.get(name('Subtype'))) === 'Widget') {
            skippedWidgets = true;
            continue;
          }
          const clone = annot.clone(context);
          clone.set(name('P'), ref);
          clone.delete(name('Popup'));
          copied.push(context.register(clone));
        }
        leaf.set(name('Annots'), context.obj(copied));
      }
      pdf.insertPage(index + 1, PDFPage.of(leaf, ref, pdf));
      labels?.splice(index + 1, 0, labels[index] ?? EMPTY_LABEL);
    }
  }
  if (labels) writePageLabels(pdf, labels);
  if (skippedWidgets) {
    ctx.warn(
      'FORM_FIELDS_NOT_DUPLICATED',
      'Form fields appear only once: duplicated pages do not include them.',
    );
  }
  return Promise.resolve();
});

const insertBlank = implementation<'insertBlank'>((ctx, args) => {
  const pdf = ctx.doc.pdf;
  const pages = pdf.getPages();
  const at = args.after === undefined ? pages.length : afterIndex(args.after, pages.length);
  let size: [number, number];
  if (args.size === undefined) {
    const neighbour = pages[Math.max(0, at - 1)];
    size = neighbour ? displayedSize(neighbour) : [595.28, 841.89];
  } else {
    size = pageSizePoints(args.size);
  }
  const labels = readPageLabels(pdf);
  for (let i = 0; i < (args.count ?? 1); i += 1) {
    pdf.insertPage(at + i, size);
    labels?.splice(at + i, 0, EMPTY_LABEL);
  }
  if (labels) writePageLabels(pdf, labels);
  return Promise.resolve();
});

// ─── metadata ────────────────────────────────────────────────────────────────────────────────

const INFO_KEYS = {
  title: 'Title',
  author: 'Author',
  subject: 'Subject',
  keywords: 'Keywords',
  creator: 'Creator',
  producer: 'Producer',
  creationDate: 'CreationDate',
  modificationDate: 'ModDate',
} as const;

const setMetadata = implementation<'setMetadata'>((ctx, args) => {
  const pdf = ctx.doc.pdf;
  const remove = (key: keyof typeof INFO_KEYS): void => {
    const info = dictOf(pdf.context, pdf.context.trailerInfo.Info);
    info?.delete(name(INFO_KEYS[key]));
  };
  const apply = <K extends keyof typeof INFO_KEYS>(
    key: K,
    set: (value: NonNullable<CoreArgs<'setMetadata'>[K]>) => void,
  ): void => {
    const value = args[key];
    if (value === undefined) return;
    if (value === null) remove(key);
    else set(value);
  };
  apply('title', (v) => pdf.setTitle(v));
  apply('author', (v) => pdf.setAuthor(v));
  apply('subject', (v) => pdf.setSubject(v));
  // One text with commas: pdf-lib would join them with spaces, and lose where each one ends. A
  // single keyword of several words needs a comma too, or it reads as several.
  apply('keywords', (v) => {
    const joined = v.join(', ');
    pdf.setKeywords([v.length === 1 && /\s/.test(joined) ? `${joined},` : joined]);
  });
  apply('creator', (v) => pdf.setCreator(v));
  apply('producer', (v) => pdf.setProducer(v));
  apply('creationDate', (v) => pdf.setCreationDate(new Date(v)));
  apply('modificationDate', (v) => pdf.setModificationDate(new Date(v)));
  if (args.modificationDate !== undefined) ctx.doc.modificationDateSet = true;
  if (args.language === null) pdf.catalog.delete(name('Lang'));
  else if (args.language !== undefined) {
    pdf.catalog.set(name('Lang'), PDFString.of(args.language));
  }
  // The language is not copied in the XMP metadata.
  const copied = Object.keys(args).some((key) => key !== 'language');
  if (copied && pdf.catalog.has(name('Metadata'))) {
    ctx.warn(
      'XMP_METADATA_NOT_UPDATED',
      'The document also has XMP metadata, which was left unchanged; some readers show it instead of the updated fields.',
    );
  }
  return Promise.resolve();
});

/** @internal */
export const operations: Readonly<Record<CoreOp, OperationImplementation>> = {
  fromImages: implementation<'fromImages'>(fromImages),
  fromText: implementation<'fromText'>(async (ctx, args) =>
    (await import('./text/from-text.ts')).fromText(ctx, args),
  ),
  fromMarkdown: implementation<'fromMarkdown'>(async (ctx, args) =>
    (await import('./text/from-text.ts')).fromMarkdown(ctx, args),
  ),
  fromSVG: implementation<'fromSVG'>(async (ctx, args) =>
    (await import('./svg/from-svg.ts')).fromSVG(ctx, args),
  ),
  merge,
  split,
  extractPages,
  removePages,
  removeBlankPages,
  reorder,
  rotate,
  duplicate,
  insertBlank,
  nUp: implementation<'nUp'>(nUp),
  booklet: implementation<'booklet'>(booklet),
  crop: implementation<'crop'>(crop),
  resize: implementation<'resize'>(resize),
  setMetadata,
  addText: implementation<'addText'>(addText),
  addImage: implementation<'addImage'>(addImage),
  addShape: implementation<'addShape'>(addShape),
  watermark: implementation<'watermark'>(watermark),
  pageNumbers: implementation<'pageNumbers'>(pageNumbers),
  bates: implementation<'bates'>(bates),
  headerFooter: implementation<'headerFooter'>(headerFooter),
  addLink: implementation<'addLink'>((ctx, args) => {
    addLink(ctx.doc.pdf, args);
    return Promise.resolve();
  }),
  setBookmarks: implementation<'setBookmarks'>((ctx, args) => {
    setBookmarks(ctx.doc.pdf, args.bookmarks);
    return Promise.resolve();
  }),
  setLayers: implementation<'setLayers'>((ctx, args) => {
    setLayers(ctx.doc.pdf, args, ctx.warn);
    return Promise.resolve();
  }),
  setPageLabels: implementation<'setPageLabels'>((ctx, args) => {
    setPageLabels(ctx.doc.pdf, args.ranges);
    return Promise.resolve();
  }),
  addAttachment: implementation<'addAttachment'>(async (ctx, args) => {
    await addAttachment(ctx.doc, await ctx.readInput(args.file), args);
  }),
  removeAttachments: implementation<'removeAttachments'>((ctx, args) =>
    removeAttachments(ctx.doc, args.names),
  ),
};
