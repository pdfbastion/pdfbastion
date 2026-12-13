/**
 * `crop` and `resize`. Cropping changes the visible area of a page (its crop box); resizing gives
 * it a new size and moves everything placed on it: content, patterns, annotations, form fields
 * and the destinations of links and bookmarks.
 */
import {
  clip,
  concatTransformationMatrix,
  endPath,
  PDFArray,
  type PDFDocument,
  PDFDict,
  PDFName,
  PDFNumber,
  type PDFObject,
  type PDFPage,
  PDFRawStream,
  PDFRef,
  PDFStream,
  PDFString,
  popGraphicsState,
  pushGraphicsState,
  rectangle,
} from '@cantoo/pdf-lib';

import type { OperationContext } from '../../api/plugin.ts';
import { PdfBastionError } from '../../errors.ts';
import type { CoreArgs } from '../../operations/core-schemas.ts';
import { resolvePages } from '../../runtime/pages.ts';
import { marginSides, pageSizePoints } from '../page-sizes.ts';
import type { PdfLibDocument } from './document.ts';
import { type Matrix, multiply, pageFrame, userBounds } from './draw.ts';
import { arrayOf, dictOf, name, nameOf, numberOf, textOf } from './objects.ts';

type Context = OperationContext<PdfLibDocument>;

/** Smallest page side kept, in points. */
const MIN_SIDE = 1;
/** Boxes and data that describe the page as it was. */
const STALE_ENTRIES = ['TrimBox', 'BleedBox', 'ArtBox', 'UserUnit', 'Thumb', 'VP'];
const MAX_DEPTH = 64;

// ─── crop ──────────────────────────────────────────────────────────────────────────────────

function cropArea(
  args: CoreArgs<'crop'>,
  width: number,
  height: number,
): { left: number; top: number; right: number; bottom: number } {
  if (args.area) {
    const { x, y } = args.area;
    return {
      left: Math.max(0, x),
      top: Math.max(0, y),
      right: Math.min(width, x + args.area.width),
      bottom: Math.min(height, y + args.area.height),
    };
  }
  const { top, right, bottom, left } = marginSides(args.margins);
  return { left, top, right: width - right, bottom: height - bottom };
}

/** @internal */
export function crop(ctx: Context, args: CoreArgs<'crop'>): Promise<void> {
  const pages = ctx.doc.pdf.getPages();
  for (const index of new Set(resolvePages(args.pages ?? 'all', pages.length))) {
    const page = pages[index];
    if (!page) continue;
    const frame = pageFrame(page);
    const { left, top, right, bottom } = cropArea(args, frame.width, frame.height);
    if (right - left < MIN_SIDE || bottom - top < MIN_SIDE) {
      throw new PdfBastionError(
        'INVALID_ARGUMENT',
        args.area
          ? `crop(): the area is outside page ${index + 1}.`
          : `crop(): the margins leave nothing of page ${index + 1}.`,
        { details: { page: index + 1, pageWidth: frame.width, pageHeight: frame.height } },
      );
    }
    const box = userBounds(frame, [
      { x: left, y: top },
      { x: right, y: bottom },
    ]);
    page.setCropBox(box.left, box.bottom, box.right - box.left, box.top - box.bottom);
  }
  return Promise.resolve();
}

// ─── resize ────────────────────────────────────────────────────────────────────────────────

const numbers = (pdf: PDFDocument, values: readonly number[]): PDFArray =>
  pdf.context.obj([...values]);

/** Scale and move: `[s 0 0 s e f]`. */
interface Placement {
  readonly scale: number;
  readonly e: number;
  readonly f: number;
}

/** Pairs of coordinates (x, y, x, y…) once placed. */
function movePoints(pdf: PDFDocument, points: PDFArray, { scale, e, f }: Placement): PDFArray {
  return numbers(
    pdf,
    Array.from(
      { length: points.size() },
      (_, i) => (numberOf(pdf.context, points.get(i)) ?? 0) * scale + (i % 2 === 0 ? e : f),
    ),
  );
}

/** Entries of an annotation holding coordinates, as one list or as a list of lists. */
const POINT_ENTRIES = ['Rect', 'QuadPoints', 'Vertices', 'L', 'CL'];
const POINT_LIST_ENTRIES = ['InkList', 'Path'];

/** Entry of a field, or of the fields above it. */
function inherited(pdf: PDFDocument, dict: PDFDict, key: string): PDFObject | undefined {
  let node: PDFDict | undefined = dict;
  for (let depth = 0; node && depth < MAX_DEPTH; depth += 1) {
    const value = node.get(name(key));
    if (value) return value;
    node = dictOf(pdf.context, node.get(name('Parent')));
  }
  return undefined;
}

function moveAnnotation(pdf: PDFDocument, annot: PDFDict, placement: Placement): void {
  const { context } = pdf;
  for (const key of POINT_ENTRIES) {
    const points = arrayOf(context, annot.get(name(key)));
    if (points) annot.set(name(key), movePoints(pdf, points, placement));
  }
  for (const key of POINT_LIST_ENTRIES) {
    const lists = arrayOf(context, annot.get(name(key)));
    if (!lists) continue;
    const moved = lists.asArray().flatMap((entry) => {
      const points = arrayOf(context, entry);
      return points ? [movePoints(pdf, points, placement)] : [];
    });
    annot.set(name(key), context.obj(moved));
  }
  const inset = arrayOf(context, annot.get(name('RD')));
  if (inset) {
    const scaled = inset.asArray().map((n) => (numberOf(context, n) ?? 0) * placement.scale);
    annot.set(name('RD'), numbers(pdf, scaled));
  }
  // Text typed later in a field, or redrawn by a reader, follows the size of its box. A size of 0
  // already fits the box.
  const style =
    inherited(pdf, annot, 'DA') ??
    (nameOf(context, annot.get(name('Subtype'))) === 'Widget'
      ? dictOf(context, pdf.catalog.get(name('AcroForm')))?.get(name('DA'))
      : undefined);
  const text = textOf(context, style);
  if (text === undefined || placement.scale === 1) return;
  const scaled = text.replace(/(\d*\.?\d+)(\s+Tf\b)/, (_, size: string, end: string) => {
    return `${Number((Number(size) * placement.scale).toFixed(3))}${end}`;
  });
  if (scaled !== text) annot.set(name('DA'), PDFString.of(scaled));
}

/**
 * Patterns (tiles, gradients) are laid out from the page's own origin, not from the transformation
 * put before its content: give the page copies that carry it.
 */
function movePatterns(
  pdf: PDFDocument,
  page: PDFPage,
  matrix: Matrix,
  copies: Map<string, PDFRef>,
): void {
  const { context } = pdf;
  const resources = dictOf(context, page.node.getInheritableAttribute(name('Resources')));
  const patterns = dictOf(context, resources?.get(name('Pattern')));
  if (!resources || !patterns || patterns.entries().length === 0) return;
  const moved = context.obj({});
  for (const [key, value] of patterns.entries()) {
    const id = value instanceof PDFRef ? `${value.toString()} ${matrix.join(' ')}` : undefined;
    let copy = id === undefined ? undefined : copies.get(id);
    if (!copy) {
      const pattern = value instanceof PDFRef ? context.lookup(value) : value;
      if (!(pattern instanceof PDFDict) && !(pattern instanceof PDFRawStream)) {
        moved.set(key, value);
        continue;
      }
      const clone = pattern.clone(context);
      const dict = clone instanceof PDFStream ? clone.dict : clone;
      const own = arrayOf(context, dict.get(name('Matrix')))
        ?.asArray()
        .map((n) => numberOf(context, n) ?? 0);
      dict.set(
        name('Matrix'),
        numbers(pdf, own?.length === 6 ? multiply(own as unknown as Matrix, matrix) : matrix),
      );
      copy = context.register(clone);
      if (id !== undefined) copies.set(id, copy);
    }
    moved.set(key, copy);
  }
  const own = resources.clone(context);
  own.set(name('Pattern'), moved);
  page.node.set(name('Resources'), own);
}

/** For each kind of destination, what its numbers are: x, y, or anything else (zoom). */
const DESTINATIONS: Readonly<Record<string, string>> = {
  XYZ: 'xy',
  FitR: 'xyxy',
  FitH: 'y',
  FitBH: 'y',
  FitV: 'x',
  FitBV: 'x',
};

/** Move the destinations `[page /XYZ x y zoom]` found anywhere in the document. */
function moveDestinations(pdf: PDFDocument, placements: ReadonlyMap<string, Placement>): void {
  const { context } = pdf;
  const seen = new Set<PDFObject>();
  const visit = (object: PDFObject, depth: number): void => {
    if (depth > MAX_DEPTH) return;
    if (object instanceof PDFStream) {
      visit(object.dict, depth + 1);
    } else if (object instanceof PDFDict) {
      for (const value of object.values()) visit(value, depth + 1);
    } else if (object instanceof PDFArray && !seen.has(object)) {
      seen.add(object);
      const [target, kind] = object.asArray();
      const axes = kind instanceof PDFName ? DESTINATIONS[kind.decodeText()] : undefined;
      const placement = target instanceof PDFRef ? placements.get(target.toString()) : undefined;
      if (axes === undefined || !placement) {
        for (const value of object.asArray()) visit(value, depth + 1);
        return;
      }
      [...axes].forEach((axis, i) => {
        const value = i + 2 < object.size() ? numberOf(context, object.get(i + 2)) : undefined;
        if (value === undefined) return;
        const offset = axis === 'x' ? placement.e : placement.f;
        object.set(i + 2, PDFNumber.of(value * placement.scale + offset));
      });
    }
  };
  for (const [, object] of context.enumerateIndirectObjects()) visit(object, 0);
}

/** @internal */
export function resize(ctx: Context, args: CoreArgs<'resize'>): Promise<void> {
  const { pdf } = ctx.doc;
  const { context } = pdf;
  const pages = pdf.getPages();
  const [width, height] = pageSizePoints(args.size);
  const placements = new Map<string, Placement>();
  const patterns = new Map<string, PDFRef>();
  const annotations = new Set<PDFDict>();

  for (const index of new Set(resolvePages(args.pages ?? 'all', pages.length))) {
    if (ctx.signal.aborted) return Promise.resolve();
    const page = pages[index];
    if (!page) continue;
    const frame = pageFrame(page);
    if (!(frame.width > 0 && frame.height > 0)) continue;
    // Named sizes are turned like the page; explicit dimensions are used as given.
    const turned = typeof args.size === 'string' && frame.width > frame.height;
    const shown = turned ? ([height, width] as const) : ([width, height] as const);
    const scale =
      args.scale === 'none' ? 1 : Math.min(shown[0] / frame.width, shown[1] / frame.height);

    // In user space, before the page's rotation.
    const old = page.getCropBox();
    const sideways = frame.matrix[0] === 0;
    const [w, h] = sideways ? [shown[1], shown[0]] : shown;
    const placement: Placement = {
      scale,
      e: (w - old.width * scale) / 2 - old.x * scale,
      f: (h - old.height * scale) / 2 - old.y * scale,
    };
    const matrix: Matrix = [scale, 0, 0, scale, placement.e, placement.f];

    movePatterns(pdf, page, matrix, patterns);
    // Clipped to what the page showed: content outside its crop box must not appear around it.
    const before = context.contentStream([
      pushGraphicsState(),
      concatTransformationMatrix(...matrix),
      rectangle(old.x, old.y, old.width, old.height),
      clip(),
      endPath(),
      pushGraphicsState(),
    ]);
    const after = context.contentStream([popGraphicsState(), popGraphicsState()]);
    const contents = page.node.get(name('Contents'));
    const list = arrayOf(context, contents)?.asArray() ?? (contents ? [contents] : []);
    if (list.length > 0) {
      page.node.set(
        name('Contents'),
        context.obj([context.register(before), ...list, context.register(after)]),
      );
    }

    const annots = arrayOf(context, page.node.get(name('Annots')));
    for (const entry of annots?.asArray() ?? []) {
      const annot = dictOf(context, entry);
      if (!annot || annotations.has(annot)) continue;
      annotations.add(annot);
      moveAnnotation(pdf, annot, placement);
    }
    for (const key of STALE_ENTRIES) page.node.delete(name(key));
    page.node.set(name('MediaBox'), numbers(pdf, [0, 0, w, h]));
    page.node.set(name('CropBox'), numbers(pdf, [0, 0, w, h]));
    placements.set(page.ref.toString(), placement);
  }
  moveDestinations(pdf, placements);
  return Promise.resolve();
}
