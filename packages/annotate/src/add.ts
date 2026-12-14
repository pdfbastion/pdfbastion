/**
 * `addAnnotations`: markup annotations with appearances drawn by the library, so every viewer
 * shows them the same way. Coordinates are those of the content operations: points from the
 * top-left corner of the displayed page.
 */
import {
  fill,
  lineTo,
  LineCapStyle,
  LineJoinStyle,
  moveTo,
  type PDFDocument,
  PDFHexString,
  type PDFPage,
  type PDFRef,
  rectangle,
  setFillingRgbColor,
  setGraphicsState,
  setLineCap,
  setLineJoin,
  setLineWidth,
  setStrokingRgbColor,
  stroke,
  pushGraphicsState,
  popGraphicsState,
} from '@cantoo/pdf-lib';
import type { OperationContext, OperationImplementation } from '@pdfbastion/core';
import type { AnnotateArgs, JsonAnnotation } from '@pdfbastion/core/internal';
import {
  AppearanceCanvas,
  assertDrawable,
  containSize,
  drawImageBox,
  drawTextBlock,
  embedImageInput,
  layoutText,
  loadFont,
  pageIndex,
  type PdfLibDocument,
  pdfColor,
  toUserSpace,
  type UserRect,
  userBounds,
} from '@pdfbastion/core/internal/pdf-lib';

import { annotsOf } from './annotations.ts';

type Context = OperationContext<PdfLibDocument>;
type Of<T extends JsonAnnotation['type']> = Extract<JsonAnnotation, { type: T }>;
type TextMarkup = Extract<JsonAnnotation, { areas: unknown }>;
type Rect = { x: number; y: number; width: number; height: number };

/** Annotation flag `Print`: printed like the page. */
const PRINT = 1 << 2;
/** @internal */
export const DEFAULT_COLORS = {
  highlight: '#ffff00',
  underline: '#ff0000',
  strikeout: '#ff0000',
  ink: '#000000',
} as const;
const NOTE_SIZE = 20;
/** @internal */
export const NOTE_COLOR = '#ffd54f';
const INK_WIDTH = 2;
const FREE_TEXT_SIZE = 12;
const FREE_TEXT_PADDING = 2;

const corners = (r: Rect): { x: number; y: number }[] => [
  { x: r.x, y: r.y },
  { x: r.x + r.width, y: r.y },
  { x: r.x, y: r.y + r.height },
  { x: r.x + r.width, y: r.y + r.height },
];

/** @internal */
export const rectArray = (r: UserRect): number[] => [r.left, r.bottom, r.right, r.top];

/** Text of `/Contents`: UTF-16 hex, any script. @internal */
export const text = (value: string): PDFHexString => PDFHexString.fromText(value);

/** Register the annotation and add it to the page. */
function attach(
  pdf: PDFDocument,
  page: PDFPage,
  entries: Record<string, unknown>,
  rect: UserRect,
  appearance: PDFRef,
): void {
  const dict = pdf.context.obj({
    Type: 'Annot',
    Rect: rectArray(rect),
    F: PRINT,
    P: page.ref,
    AP: { N: appearance },
    ...entries,
  } as Parameters<PDFDocument['context']['obj']>[0]);
  annotsOf(page).push(pdf.context.register(dict));
}

/** `/C` and `/CA` entries of a color. */
function colorEntries(color: string): Record<string, unknown> {
  const { color: rgb, alpha } = pdfColor(color as `#${string}`);
  return {
    C: [rgb.red, rgb.green, rgb.blue],
    ...(alpha < 1 ? { CA: alpha } : {}),
  };
}

function textMarkup(pdf: PDFDocument, page: PDFPage, a: TextMarkup): void {
  const color = a.color ?? DEFAULT_COLORS[a.type];
  const { color: rgb, alpha } = pdfColor(color);
  const canvas = new AppearanceCanvas(pdf, page);
  // Highlights multiply with the page so the text under them stays readable.
  const state = canvas.opacity(alpha, alpha, a.type === 'highlight' ? 'Multiply' : undefined);
  canvas.push(pushGraphicsState(), setFillingRgbColor(rgb.red, rgb.green, rgb.blue));
  if (state) canvas.push(setGraphicsState(state));
  const quadPoints: number[] = [];
  for (const area of a.areas) {
    // Top-left, top-right, bottom-left, bottom-right, as viewers expect.
    for (const corner of corners(area))
      quadPoints.push(...toUserSpace(canvas.frame, corner.x, corner.y));
    const bottom = canvas.up(area.y + area.height);
    const thickness = Math.max(0.5, area.height / 14);
    if (a.type === 'highlight') {
      canvas.push(rectangle(area.x, bottom, area.width, area.height));
    } else if (a.type === 'underline') {
      canvas.push(rectangle(area.x, bottom + thickness, area.width, thickness));
    } else {
      const middle = bottom + area.height / 2;
      canvas.push(rectangle(area.x, middle - thickness / 2, area.width, thickness));
    }
  }
  canvas.push(fill(), popGraphicsState());
  const rect = userBounds(canvas.frame, a.areas.flatMap(corners));
  attach(
    pdf,
    page,
    {
      Subtype:
        a.type === 'highlight' ? 'Highlight' : a.type === 'underline' ? 'Underline' : 'StrikeOut',
      QuadPoints: quadPoints,
      ...colorEntries(color),
      ...(a.note === undefined ? {} : { Contents: text(a.note) }),
    },
    rect,
    canvas.finish(rect),
  );
}

/** A sheet of paper with three lines of text, in `area`. @internal */
export function drawNoteIcon(canvas: AppearanceCanvas, area: Rect, background: string): void {
  const { color } = pdfColor(background as `#${string}`);
  const bottom = canvas.up(area.y + area.height);
  const outline = rectangle(
    area.x + 0.5,
    bottom + 0.5,
    Math.max(0, area.width - 1),
    Math.max(0, area.height - 1),
  );
  canvas.push(
    pushGraphicsState(),
    setLineWidth(1),
    setFillingRgbColor(color.red, color.green, color.blue),
    setStrokingRgbColor(0.3, 0.3, 0.3),
    outline,
    fill(),
    outline,
    stroke(),
  );
  const margin = area.width / 5;
  for (const line of [0.3, 0.5, 0.7]) {
    const y = bottom + area.height * (1 - line);
    canvas.push(moveTo(area.x + margin, y), lineTo(area.x + area.width - margin, y), stroke());
  }
  canvas.push(popGraphicsState());
}

function note(pdf: PDFDocument, page: PDFPage, a: Of<'note'>): void {
  const canvas = new AppearanceCanvas(pdf, page);
  const area = { x: a.at.x, y: a.at.y, width: NOTE_SIZE, height: NOTE_SIZE };
  drawNoteIcon(canvas, area, NOTE_COLOR);
  const rect = userBounds(canvas.frame, corners(area));
  attach(
    pdf,
    page,
    {
      Subtype: 'Text',
      Name: 'Comment',
      Open: false,
      Contents: text(a.text),
      ...colorEntries(NOTE_COLOR),
    },
    rect,
    canvas.finish(rect),
  );
}

async function freeText(ctx: Context, page: PDFPage, a: Of<'freeText'>): Promise<void> {
  const pdf = ctx.doc.pdf;
  const loaded = await loadFont(ctx, a.font);
  assertDrawable(loaded, a.text, 'addAnnotations freeText');
  const size = a.size ?? FREE_TEXT_SIZE;
  const block = layoutText(loaded.font, a.text, size, {
    maxWidth: Math.max(1, a.area.width - 2 * FREE_TEXT_PADDING),
  });
  const canvas = new AppearanceCanvas(pdf, page);
  drawTextBlock(canvas, loaded.font, block, {
    left: a.area.x + FREE_TEXT_PADDING,
    top: a.area.y + FREE_TEXT_PADDING,
    color: a.color,
    opacity: a.opacity,
  });
  const color = pdfColor(a.color ?? '#000000').color;
  const rect = userBounds(canvas.frame, corners(a.area));
  attach(
    pdf,
    page,
    {
      Subtype: 'FreeText',
      Contents: text(a.text),
      // Used by viewers that redraw the text when it is edited.
      DA: `/Helv ${size} Tf ${color.red} ${color.green} ${color.blue} rg`,
      BS: { W: 0 },
      ...(a.opacity === undefined || a.opacity >= 1 ? {} : { CA: a.opacity }),
    },
    rect,
    canvas.finish(rect),
  );
}

function ink(pdf: PDFDocument, page: PDFPage, a: Of<'ink'>): void {
  const color = a.color ?? DEFAULT_COLORS.ink;
  const width = a.width ?? INK_WIDTH;
  const { color: rgb, alpha } = pdfColor(color);
  const canvas = new AppearanceCanvas(pdf, page);
  const state = canvas.opacity(alpha);
  canvas.push(
    pushGraphicsState(),
    setLineWidth(width),
    setLineCap(LineCapStyle.Round),
    setLineJoin(LineJoinStyle.Round),
    setStrokingRgbColor(rgb.red, rgb.green, rgb.blue),
  );
  if (state) canvas.push(setGraphicsState(state));
  for (const path of a.paths) {
    const [first, ...rest] = path;
    if (!first) continue;
    canvas.push(moveTo(first.x, canvas.up(first.y)));
    // A single point draws a dot (round caps).
    for (const point of rest.length > 0 ? rest : [first]) {
      canvas.push(lineTo(point.x, canvas.up(point.y)));
    }
    canvas.push(stroke());
  }
  canvas.push(popGraphicsState());
  const rect = userBounds(canvas.frame, a.paths.flat(), width / 2 + 1);
  attach(
    pdf,
    page,
    {
      Subtype: 'Ink',
      InkList: a.paths.map((path) => path.flatMap((p) => toUserSpace(canvas.frame, p.x, p.y))),
      BS: { W: width, S: 'S' },
      ...colorEntries(color),
    },
    rect,
    canvas.finish(rect),
  );
}

async function stamp(ctx: Context, page: PDFPage, a: Of<'stamp'>): Promise<void> {
  const pdf = ctx.doc.pdf;
  const embedded = await embedImageInput(ctx, a.image, {
    label: 'The stamp image',
    details: { input: a.image.$input },
  });
  const canvas = new AppearanceCanvas(pdf, page);
  const size = containSize(embedded.width, embedded.height, a.area.width, a.area.height);
  drawImageBox(canvas, embedded, {
    x: a.area.x + (a.area.width - size.width) / 2,
    y: a.area.y + (a.area.height - size.height) / 2,
    ...size,
  });
  const rect = userBounds(canvas.frame, corners(a.area));
  attach(pdf, page, { Subtype: 'Stamp' }, rect, canvas.finish(rect));
}

/** @internal */
export const addAnnotations: OperationImplementation = {
  run: async (ctx, raw) => {
    const context = ctx as Context;
    const args = raw as AnnotateArgs<'addAnnotations'>;
    const pdf = context.doc.pdf;
    const pages = pdf.getPages();
    for (const a of args.annotations) {
      if (context.signal.aborted) return;
      const page = pages[pageIndex(a.page, pages.length)];
      if (!page) continue;
      switch (a.type) {
        case 'highlight':
        case 'underline':
        case 'strikeout':
          textMarkup(pdf, page, a);
          break;
        case 'note':
          note(pdf, page, a);
          break;
        case 'freeText':
          await freeText(context, page, a);
          break;
        case 'ink':
          ink(pdf, page, a);
          break;
        case 'stamp':
          await stamp(context, page, a);
          break;
      }
    }
  },
};
