/**
 * `nUp` and `booklet`: several source pages on each sheet. A source page becomes a form XObject
 * holding its content, resources and crop box, and the sheet draws it scaled into a cell, so text
 * stays text and fonts and images stay shared.
 */
import {
  concatTransformationMatrix,
  degrees,
  drawObject,
  drawRectangle,
  type PDFDocument,
  type PDFPage,
  type PDFRef,
  popGraphicsState,
  pushGraphicsState,
} from '@cantoo/pdf-lib';

import type { Color } from '../../api/geometry.ts';
import type { OperationContext } from '../../api/plugin.ts';
import { PdfBastionError } from '../../errors.ts';
import type { CoreArgs } from '../../operations/core-schemas.ts';
import { pageSizePoints } from '../page-sizes.ts';
import { pageContentBytes } from './content-stream.ts';
import type { PdfLibDocument } from './document.ts';
import {
  containSize,
  type Matrix,
  multiply,
  PageCanvas,
  type PageFrame,
  pageFrame,
  pdfColor,
} from './draw.ts';
import { arrayOf, dictOf, name, nameOf } from './objects.ts';
import { retargetOutline } from './outline.ts';
import { dropRemovedPageReferences } from './pages.ts';

type Context = OperationContext<PdfLibDocument>;
type Size = readonly [width: number, height: number];

/** A rectangle of a sheet, from its top-left corner, y down. */
interface Cell {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** Source pages (0-based, `undefined` = blank) of one sheet, in the order of its cells. */
type SheetPages = readonly (number | undefined)[];

/** How large a page is drawn in a cell: its scale. */
function scaleIn(page: Size, width: number, height: number): number {
  return Math.min(width / page[0], height / page[1]);
}

function assertRoom(operation: string, cell: { width: number; height: number }): void {
  if (cell.width > 0 && cell.height > 0) return;
  throw new PdfBastionError(
    'INVALID_ARGUMENT',
    `${operation}(): the margins leave no room for the pages on the sheet.`,
    { details: { cellWidth: cell.width, cellHeight: cell.height } },
  );
}

/** From a page's user space to "displayed, y up" coordinates: the frame's matrix inverted. */
function toDisplayed({ matrix: [a, b, c, d, e, f] }: PageFrame): Matrix {
  // A rotation by a multiple of 90° and a translation: the inverse rotation is the transpose.
  return [a, c, b, d, -(a * e + b * f), -(c * e + d * f)];
}

/** The page as a form XObject in its own user space, clipped to its crop box. */
function pageForm(pdf: PDFDocument, page: PDFPage, number: number): PDFRef {
  const content = pageContentBytes(page);
  if (!content) {
    throw new PdfBastionError('CORRUPT_FILE', `The content of page ${number} cannot be read.`, {
      details: { page: number },
    });
  }
  const { x, y, width, height } = page.getCropBox();
  const { context } = pdf;
  const form = context.flateStream(content, {
    Type: 'XObject',
    Subtype: 'Form',
    BBox: [x, y, x + width, y + height],
  });
  form.dict.set(
    name('Resources'),
    page.node.getInheritableAttribute(name('Resources')) ?? context.obj({}),
  );
  // Transparency is blended in the page's group: keep it, or colors may change.
  const group = page.node.get(name('Group'));
  if (group) form.dict.set(name('Group'), group);
  return context.register(form);
}

/** Forget what only makes sense for the source pages. */
function dropPageStructure(pdf: PDFDocument): void {
  const { catalog, context } = pdf;
  for (const key of ['AcroForm', 'StructTreeRoot', 'MarkInfo', 'PageLabels']) {
    catalog.delete(name(key));
  }
  const open = catalog.get(name('OpenAction'));
  const action = dictOf(context, open);
  if (arrayOf(context, open) || nameOf(context, action?.get(name('S'))) === 'GoTo') {
    catalog.delete(name('OpenAction'));
  }
}

/** Replace the pages of the document by sheets holding them. */
function impose(
  ctx: Context,
  size: Size,
  cells: readonly Cell[],
  sheets: readonly SheetPages[],
  border?: Color,
): void {
  const { pdf } = ctx.doc;
  const pages = pdf.getPages();
  const sheetOf = new Map<string, PDFRef>();
  const stroke = border === undefined ? undefined : pdfColor(border);
  let annotated: number | undefined;

  for (const sheet of sheets) {
    if (ctx.signal.aborted) return;
    const target = pdf.addPage([...size]);
    // A new page inherits these from the page tree it lands in.
    target.setCropBox(0, 0, ...size);
    target.setRotation(degrees(0));
    const canvas = new PageCanvas(pdf, target);
    sheet.forEach((index, i) => {
      const page = index === undefined ? undefined : pages[index];
      const cell = cells[i];
      if (index === undefined || !page || !cell) return;
      sheetOf.set(page.ref.toString(), target.ref);
      if ((arrayOf(pdf.context, page.node.get(name('Annots')))?.size() ?? 0) > 0) {
        annotated ??= index + 1;
      }
      const frame = pageFrame(page);
      if (!(frame.width > 0 && frame.height > 0)) return;
      const { width, height } = containSize(frame.width, frame.height, cell.width, cell.height);
      const x = cell.x + (cell.width - width) / 2;
      const y = canvas.up(cell.y + (cell.height + height) / 2);
      const scale = width / frame.width;
      canvas.push(
        pushGraphicsState(),
        concatTransformationMatrix(...multiply(toDisplayed(frame), [scale, 0, 0, scale, x, y])),
        drawObject(canvas.formName(pageForm(pdf, page, index + 1))),
        popGraphicsState(),
      );
      if (stroke) {
        const state = canvas.opacity(stroke.alpha);
        canvas.push(
          ...drawRectangle({
            x,
            y,
            width,
            height,
            color: undefined,
            borderColor: stroke.color,
            borderWidth: 0.5,
            rotate: degrees(0),
            xSkew: degrees(0),
            ySkew: degrees(0),
            ...(state ? { graphicsState: state } : {}),
          }),
        );
      }
    });
    canvas.finish();
  }

  if (annotated !== undefined) {
    ctx.warn(
      'ANNOTATIONS_NOT_KEPT',
      'Links, annotations and form fields are not kept on the sheets. Run flattenForm() and flattenAnnotations() first to keep their appearance.',
      annotated,
    );
  }
  retargetOutline(pdf, sheetOf);
  for (let i = pages.length - 1; i >= 0; i -= 1) pdf.removePage(i);
  dropRemovedPageReferences(pdf);
  dropPageStructure(pdf);
}

// ─── nUp ───────────────────────────────────────────────────────────────────────────────────

const GRIDS = { 2: [2, 1], 4: [2, 2], 6: [3, 2], 9: [3, 3], 16: [4, 4] } as const;

/** @internal */
export function nUp(ctx: Context, args: CoreArgs<'nUp'>): Promise<void> {
  const pages = ctx.doc.pdf.getPages();
  const first = pages[0];
  if (!first) return Promise.resolve();
  const frame = pageFrame(first);
  const page: Size = [frame.width, frame.height];
  const margin = args.margin ?? 0;
  const gap = args.gap ?? 0;
  const { sheetSize } = args;

  // Among the ways to turn the sheet and the grid, the one that draws the first page largest.
  // Explicit dimensions are used as given.
  const [w, h] = sheetSize === undefined ? page : pageSizePoints(sheetSize);
  const given: Size = [w, h];
  const sizes: Size[] = typeof sheetSize === 'object' ? [given] : [given, [h, w]];
  const [long, short] = GRIDS[args.perSheet];
  const layouts = sizes.flatMap((size) =>
    [[long, short] as const, [short, long] as const].map(([columns, rows]) => {
      const width = (size[0] - 2 * margin - (columns - 1) * gap) / columns;
      const height = (size[1] - 2 * margin - (rows - 1) * gap) / rows;
      return { size, columns, rows, width, height, scale: scaleIn(page, width, height) };
    }),
  );
  const best = layouts.reduce((a, b) => (b.scale > a.scale + 1e-6 ? b : a));
  assertRoom('nUp', best);

  const cells = Array.from({ length: args.perSheet }, (_, i): Cell => {
    const column = i % best.columns;
    const row = Math.floor(i / best.columns);
    return {
      x:
        margin +
        (args.direction === 'rtl' ? best.columns - 1 - column : column) * (best.width + gap),
      y: margin + row * (best.height + gap),
      width: best.width,
      height: best.height,
    };
  });
  const sheets = Array.from({ length: Math.ceil(pages.length / args.perSheet) }, (_, sheet) =>
    cells.map((_cell, i) => sheet * args.perSheet + i),
  );
  impose(ctx, best.size, cells, sheets, args.border);
  return Promise.resolve();
}

// ─── booklet ───────────────────────────────────────────────────────────────────────────────

/**
 * Pages of each side of the folded sheets, in print order: front then back, outermost sheet
 * first. `undefined` is a blank page added to reach a multiple of 4.
 *
 * @internal
 */
export function bookletOrder(pageCount: number, binding: 'left' | 'right'): SheetPages[] {
  const total = Math.ceil(pageCount / 4) * 4;
  const page = (index: number): number | undefined => (index < pageCount ? index : undefined);
  return Array.from({ length: total / 2 }, (_, side) => {
    const outer = page(total - 1 - side);
    const inner = page(side);
    // Fronts have the later page on the left, backs on the right; mirrored for a right binding.
    return (side % 2 === 0) === (binding === 'left') ? [outer, inner] : [inner, outer];
  });
}

/** @internal */
export function booklet(ctx: Context, args: CoreArgs<'booklet'>): Promise<void> {
  const pages = ctx.doc.pdf.getPages();
  const first = pages[0];
  if (!first) return Promise.resolve();
  const margin = args.margin ?? 0;
  const gutter = args.gutter ?? 0;
  let size: Size;
  if (args.sheetSize === undefined) {
    const frame = pageFrame(first);
    size = [2 * frame.width, frame.height];
  } else {
    const [w, h] = pageSizePoints(args.sheetSize);
    size = typeof args.sheetSize === 'object' ? [w, h] : [Math.max(w, h), Math.min(w, h)];
  }
  const width = size[0] / 2 - margin - gutter;
  const height = size[1] - 2 * margin;
  assertRoom('booklet', { width, height });
  const cells: Cell[] = [
    { x: margin, y: margin, width, height },
    { x: size[0] / 2 + gutter, y: margin, width, height },
  ];
  impose(ctx, size, cells, bookletOrder(pages.length, args.binding ?? 'left'));
  return Promise.resolve();
}
