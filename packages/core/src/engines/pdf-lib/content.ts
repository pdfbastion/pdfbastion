/**
 * Content operations on pdf-lib: text, images, shapes, watermarks, page numbers, headers and
 * footers, drawn on existing pages in displayed-page coordinates (see `draw.ts`).
 */
import { degrees, drawEllipse, drawLine, drawRectangle, type PDFFont } from '@cantoo/pdf-lib';

import type { Anchor } from '../../api/geometry.ts';
import type { OperationContext } from '../../api/plugin.ts';
import type { CoreArgs } from '../../operations/core-schemas.ts';
import type { JsonTextStyle } from '../../operations/content-schemas.ts';
import { resolvePages } from '../../runtime/pages.ts';
import type { PdfLibDocument } from './document.ts';
import {
  anchorAlign,
  anchorBox,
  assertDrawable,
  drawImageBox,
  drawTextBlock,
  layoutText,
  loadFont,
  PageCanvas,
  pdfColor,
} from './draw.ts';
import { embedImageInput, POINTS_PER_PIXEL } from './images.ts';

type Context = OperationContext<PdfLibDocument>;

/** Default font size of `TextStyle`. */
const DEFAULT_SIZE = 12;
/** Default distance from the page edges for anchored text (half an inch). */
const DEFAULT_MARGIN = 36;
/** Default font size of text watermarks. */
const WATERMARK_SIZE = 60;
/** Default opacity of watermarks. */
const WATERMARK_OPACITY = 0.3;

/** Pages to draw on, in page order (0-based). */
function selectedPages(ctx: Context, pages: CoreArgs<'addText'>['pages']): number[] {
  const indexes = resolvePages(pages ?? 'all', ctx.doc.pdf.getPageCount());
  return [...new Set(indexes)].sort((a, b) => a - b);
}

/** Run `draw` on each selected page and write the result. */
async function eachPage(
  ctx: Context,
  pages: CoreArgs<'addText'>['pages'],
  draw: (canvas: PageCanvas, index: number) => void | Promise<void>,
  options: { readonly behind?: boolean | undefined } = {},
): Promise<void> {
  const all = ctx.doc.pdf.getPages();
  for (const index of selectedPages(ctx, pages)) {
    if (ctx.signal.aborted) return;
    const page = all[index];
    if (!page) continue;
    const canvas = new PageCanvas(ctx.doc.pdf, page);
    await draw(canvas, index);
    canvas.finish({ behind: options.behind === true });
  }
}

// ─── addText ───────────────────────────────────────────────────────────────────────────────

/** @internal */
export async function addText(ctx: Context, args: CoreArgs<'addText'>): Promise<void> {
  const loaded = await loadFont(ctx, args.font);
  assertDrawable(loaded, args.text, 'addText');
  const block = layoutText(loaded.font, args.text, args.size ?? DEFAULT_SIZE, {
    maxWidth: args.maxWidth,
    lineHeight: args.lineHeight,
  });
  const align = args.align ?? 'left';
  // Without maxWidth, `at.x` is where the lines start, are centered or end.
  const boxWidth = args.maxWidth ?? block.width;
  const left =
    args.maxWidth !== undefined || align === 'left'
      ? args.at.x
      : align === 'center'
        ? args.at.x - block.width / 2
        : args.at.x - block.width;
  await eachPage(ctx, args.pages, (canvas) => {
    drawTextBlock(canvas, loaded.font, block, {
      left,
      top: args.at.y,
      boxWidth,
      align,
      rotate: args.rotate,
      pivot: args.at,
      color: args.color,
      opacity: args.opacity,
    });
  });
}

// ─── addImage ──────────────────────────────────────────────────────────────────────────────

/** @internal */
export async function addImage(ctx: Context, args: CoreArgs<'addImage'>): Promise<void> {
  const embedded = await embedImageInput(ctx, args.image, {
    label: 'The image',
    details: { input: args.image.$input },
  });
  const ratio = embedded.width / embedded.height;
  const { width, height } = args.at;
  const size =
    width !== undefined && height !== undefined
      ? { width, height }
      : width !== undefined
        ? { width, height: width / ratio }
        : height !== undefined
          ? { width: height * ratio, height }
          : {
              width: embedded.width * POINTS_PER_PIXEL,
              height: embedded.height * POINTS_PER_PIXEL,
            };
  await eachPage(ctx, args.pages, (canvas) => {
    drawImageBox(
      canvas,
      embedded,
      { x: args.at.x, y: args.at.y, ...size },
      {
        opacity: args.opacity,
      },
    );
  });
}

// ─── addShape ──────────────────────────────────────────────────────────────────────────────

/** @internal */
export async function addShape(ctx: Context, args: CoreArgs<'addShape'>): Promise<void> {
  // Neither fill nor stroke: a black outline.
  const strokeColor = args.stroke ?? (args.fill === undefined ? '#000000' : undefined);
  const stroke = strokeColor === undefined ? undefined : pdfColor(strokeColor);
  const fill = args.fill === undefined ? undefined : pdfColor(args.fill);
  const strokeWidth = stroke ? (args.strokeWidth ?? 1) : 0;
  const opacity = args.opacity ?? 1;
  const { shape } = args;
  await eachPage(ctx, args.pages, (canvas) => {
    const state = canvas.opacity((fill?.alpha ?? 1) * opacity, (stroke?.alpha ?? 1) * opacity);
    const graphicsState = state ? { graphicsState: state } : {};
    if (shape.type === 'line') {
      canvas.push(
        ...drawLine({
          start: { x: shape.from.x, y: canvas.up(shape.from.y) },
          end: { x: shape.to.x, y: canvas.up(shape.to.y) },
          thickness: strokeWidth,
          // A line has no fill: `fill` alone colors it.
          color: (stroke ?? fill)?.color,
          ...graphicsState,
        }),
      );
      return;
    }
    if (shape.type === 'rectangle') {
      canvas.push(
        ...drawRectangle({
          x: shape.x,
          y: canvas.up(shape.y + shape.height),
          width: shape.width,
          height: shape.height,
          color: fill?.color,
          borderColor: stroke?.color,
          borderWidth: strokeWidth,
          rotate: degrees(0),
          xSkew: degrees(0),
          ySkew: degrees(0),
          ...graphicsState,
        }),
      );
      return;
    }
    canvas.push(
      ...drawEllipse({
        x: shape.x + shape.width / 2,
        y: canvas.up(shape.y + shape.height / 2),
        xScale: shape.width / 2,
        yScale: shape.height / 2,
        color: fill?.color,
        borderColor: stroke?.color,
        borderWidth: strokeWidth,
        ...graphicsState,
      }),
    );
  });
}

// ─── watermark ─────────────────────────────────────────────────────────────────────────────

/** @internal */
export async function watermark(ctx: Context, args: CoreArgs<'watermark'>): Promise<void> {
  const position: Anchor = args.position ?? 'center';
  const opacity = args.opacity ?? WATERMARK_OPACITY;
  const margin = DEFAULT_MARGIN;
  const options = { behind: args.behind };

  if ('text' in args) {
    const loaded = await loadFont(ctx, args.font);
    assertDrawable(loaded, args.text, 'watermark');
    const block = layoutText(loaded.font, args.text, args.size ?? WATERMARK_SIZE);
    const rotate = args.rotate ?? 45;
    await eachPage(
      ctx,
      args.pages,
      (canvas) => {
        const box = anchorBox(position, canvas.frame, block.width, block.height, margin);
        drawTextBlock(canvas, loaded.font, block, {
          left: box.x,
          top: box.y,
          align: 'center',
          rotate,
          pivot: { x: box.x + block.width / 2, y: box.y + block.height / 2 },
          color: args.color,
          opacity,
        });
      },
      options,
    );
    return;
  }

  const embedded = await embedImageInput(ctx, args.image, {
    label: 'The watermark image',
    details: { input: args.image.$input },
  });
  await eachPage(
    ctx,
    args.pages,
    (canvas) => {
      // Default width: half the displayed page width.
      const width = args.width ?? canvas.frame.width / 2;
      const height = (width * embedded.height) / embedded.width;
      const box = anchorBox(position, canvas.frame, width, height, margin);
      drawImageBox(canvas, embedded, { ...box, width, height }, { opacity, rotate: args.rotate });
    },
    options,
  );
}

// ─── pageNumbers, bates, headerFooter ───────────────────────────────────────────────────────────

/** Replace `{page}`, `{total}`, `{date}` and `{title}`; other text is kept as written. @internal */
export function fillTemplate(
  template: string,
  values: Readonly<Partial<Record<'page' | 'total' | 'date' | 'title', string>>>,
): string {
  return template.replace(/\{(page|total|date|title)\}/g, (match, key: keyof typeof values) => {
    return values[key] ?? match;
  });
}

/** Today in the local time zone, `YYYY-MM-DD`. */
function today(): string {
  const now = new Date();
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** Draw one line of anchored text on a page. */
function drawAnchored(
  canvas: PageCanvas,
  font: PDFFont,
  text: string,
  style: JsonTextStyle,
  anchor: Anchor,
  margin: number,
): void {
  const block = layoutText(font, text, style.size ?? DEFAULT_SIZE);
  const box = anchorBox(anchor, canvas.frame, block.width, block.height, margin);
  drawTextBlock(canvas, font, block, {
    left: box.x,
    top: box.y,
    align: anchorAlign(anchor),
    color: style.color,
    opacity: style.opacity,
  });
}

/** @internal */
export async function pageNumbers(ctx: Context, args: CoreArgs<'pageNumbers'>): Promise<void> {
  const loaded = await loadFont(ctx, args.font);
  const indexes = selectedPages(ctx, args.pages);
  const first = indexes[0];
  const last = indexes.at(-1);
  if (first === undefined || last === undefined) return;
  // The number shown on a page: its own number, shifted so the first selected page shows startAt.
  const shift = (args.startAt ?? first + 1) - (first + 1);
  const total = String(last + 1 + shift);
  const format = args.format ?? '{page}';
  const position = args.position ?? 'bottom';
  await eachPage(ctx, args.pages, (canvas, index) => {
    const text = fillTemplate(format, { page: String(index + 1 + shift), total });
    assertDrawable(loaded, text, 'pageNumbers');
    drawAnchored(canvas, loaded.font, text, args, position, args.margin ?? DEFAULT_MARGIN);
  });
}

/** Default width of Bates numbers: `000001`. */
const BATES_DIGITS = 6;

/** @internal */
export async function bates(ctx: Context, args: CoreArgs<'bates'>): Promise<void> {
  const loaded = await loadFont(ctx, args.font);
  const start = args.start ?? 1;
  const digits = args.digits ?? BATES_DIGITS;
  const last = start + selectedPages(ctx, args.pages).length - 1;
  if (String(last).length > digits) {
    ctx.warn(
      'BATES_DIGITS_EXCEEDED',
      `The numbers go up to ${last}, which does not fit in ${digits} digits: the longer ones are written in full and no longer sort as text.`,
    );
  }
  let number = start;
  await eachPage(ctx, args.pages, (canvas) => {
    const padded = String(number).padStart(digits, '0');
    const text = `${args.prefix ?? ''}${padded}${args.suffix ?? ''}`;
    number += 1;
    assertDrawable(loaded, text, 'bates');
    const position = args.position ?? 'bottom-right';
    drawAnchored(canvas, loaded.font, text, args, position, args.margin ?? DEFAULT_MARGIN);
  });
}

const SLOTS: readonly { readonly key: 'left' | 'center' | 'right'; readonly side: string }[] = [
  { key: 'left', side: '-left' },
  { key: 'center', side: '' },
  { key: 'right', side: '-right' },
];

/** @internal */
export async function headerFooter(ctx: Context, args: CoreArgs<'headerFooter'>): Promise<void> {
  const loaded = await loadFont(ctx, args.font);
  const pdf = ctx.doc.pdf;
  let title = '';
  try {
    title = pdf.getTitle() ?? '';
  } catch {
    // An unreadable title is left empty.
  }
  const values = { total: String(pdf.getPageCount()), date: today(), title };
  const margin = args.margin ?? DEFAULT_MARGIN;
  const rows = [
    { slots: args.header, edge: 'top' },
    { slots: args.footer, edge: 'bottom' },
  ] as const;
  await eachPage(ctx, args.pages, (canvas, index) => {
    for (const { slots, edge } of rows) {
      if (!slots) continue;
      for (const { key, side } of SLOTS) {
        const template = slots[key];
        if (template === undefined || template === '') continue;
        const text = fillTemplate(template, { ...values, page: String(index + 1) });
        assertDrawable(loaded, text, 'headerFooter');
        drawAnchored(canvas, loaded.font, text, args, `${edge}${side}` as Anchor, margin);
      }
    }
  });
}
