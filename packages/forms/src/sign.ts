/**
 * `signVisual`: a visual signature (image or typed name) in an area, with an optional date under
 * it and initials on the other pages. It is not a digital (cryptographic) signature.
 */
import {
  type OperationContext,
  type OperationImplementation,
  PdfBastionError,
} from '@pdfbastion/core';
import type { FormsArgs } from '@pdfbastion/core/internal';
import {
  anchorAlign,
  anchorBox,
  assertDrawable,
  containSize,
  drawImageBox,
  drawTextBlock,
  embedImageInput,
  layoutText,
  loadFont,
  PageCanvas,
  type PdfLibDocument,
  pageIndex,
} from '@pdfbastion/core/internal/pdf-lib';

type Context = OperationContext<PdfLibDocument>;
type Args = FormsArgs<'signVisual'>;

/** Typed signatures default to an italic serif, the closest standard font to handwriting. */
const SIGNATURE_FONT = 'Times-Italic';
const DATE_FONT = 'Helvetica';
const DATE_SIZE = 10;
/** Space between the signature area and the date. */
const DATE_GAP = 4;
const DEFAULT_LOCALE = 'en-US';
const INITIALS_FONT = 'Times-Italic';
const INITIALS_SIZE = 12;
const INITIALS_MARGIN = 36;

function signedPages(page: Args['page'], pageCount: number): number[] {
  if (page === 'all') return Array.from({ length: pageCount }, (_, i) => i);
  return [page === 'last' ? pageCount - 1 : pageIndex(page, pageCount)];
}

/** The date as `Intl.DateTimeFormat` writes it; default `en-US`, long style. */
function formatDate(date: Exclude<Args['date'], undefined | false>, now: Date): string {
  const options = date === true ? {} : date;
  const locale = options.locale ?? DEFAULT_LOCALE;
  let format: Intl.DateTimeFormat;
  try {
    format = new Intl.DateTimeFormat(locale, { dateStyle: options.style ?? 'long' });
  } catch (cause) {
    throw new PdfBastionError('INVALID_ARGUMENT', `signVisual: invalid date locale "${locale}".`, {
      details: { locale },
      cause,
    });
  }
  // Some locales separate with no-break spaces, which the standard fonts draw as plain spaces.
  return format.format(now).replace(/[\u00a0\u202f]/g, ' ');
}

type Draw = (canvas: PageCanvas) => void;

/** The signature, contain-fitted and centered in the area. */
async function signatureDrawer(ctx: Context, args: Args): Promise<Draw> {
  const { area, signature } = args;
  if ('image' in signature) {
    const embedded = await embedImageInput(ctx, signature.image, {
      label: 'The signature image',
      details: { input: signature.image.$input },
    });
    const size = containSize(embedded.width, embedded.height, area.width, area.height);
    const box = {
      x: area.x + (area.width - size.width) / 2,
      y: area.y + (area.height - size.height) / 2,
      ...size,
    };
    return (canvas) => {
      drawImageBox(canvas, embedded, box);
    };
  }
  const loaded = await loadFont(ctx, signature.font ?? SIGNATURE_FONT);
  assertDrawable(loaded, signature.text, 'signVisual signature');
  // Without a size, the largest that fits the area (lines are not wrapped).
  const unit = layoutText(loaded.font, signature.text, 1);
  const size =
    signature.size ??
    Math.min(area.height / unit.height, unit.width > 0 ? area.width / unit.width : Infinity);
  const block = layoutText(loaded.font, signature.text, size);
  return (canvas) => {
    drawTextBlock(canvas, loaded.font, block, {
      left: area.x,
      top: area.y + (area.height - block.height) / 2,
      boxWidth: area.width,
      align: 'center',
      color: signature.color,
      opacity: signature.opacity,
    });
  };
}

/** The date, centered under the area. */
async function dateDrawer(ctx: Context, args: Args): Promise<Draw | undefined> {
  if (args.date === undefined || args.date === false) return undefined;
  const text = formatDate(args.date, new Date());
  const loaded = await loadFont(ctx, DATE_FONT);
  assertDrawable(loaded, text, 'signVisual date');
  const block = layoutText(loaded.font, text, DATE_SIZE);
  const { area } = args;
  return (canvas) => {
    drawTextBlock(canvas, loaded.font, block, {
      left: area.x,
      top: area.y + area.height + DATE_GAP,
      boxWidth: area.width,
      align: 'center',
    });
  };
}

/** The initials at an anchor of the page (default bottom-right). */
async function initialsDrawer(ctx: Context, args: Args): Promise<Draw | undefined> {
  const initials = args.initials;
  if (!initials) return undefined;
  const loaded = await loadFont(ctx, initials.font ?? INITIALS_FONT);
  assertDrawable(loaded, initials.text, 'signVisual initials');
  const block = layoutText(loaded.font, initials.text, initials.size ?? INITIALS_SIZE);
  const anchor = initials.position ?? 'bottom-right';
  return (canvas) => {
    const corner = anchorBox(anchor, canvas.frame, block.width, block.height, INITIALS_MARGIN);
    drawTextBlock(canvas, loaded.font, block, {
      left: corner.x,
      top: corner.y,
      align: anchorAlign(anchor),
      color: initials.color,
      opacity: initials.opacity,
    });
  };
}

/** @internal */
export const signVisual: OperationImplementation = {
  run: async (ctx, raw) => {
    const context = ctx as Context;
    const args = raw as Args;
    const pdf = context.doc.pdf;
    const pages = pdf.getPages();
    const signed = new Set(signedPages(args.page, pages.length));
    const signature = await signatureDrawer(context, args);
    const date = await dateDrawer(context, args);
    const initials = await initialsDrawer(context, args);
    for (const [index, page] of pages.entries()) {
      if (context.signal.aborted) return;
      const isSigned = signed.has(index);
      if (!isSigned && !initials) continue;
      const canvas = new PageCanvas(pdf, page);
      if (isSigned) {
        signature(canvas);
        date?.(canvas);
      } else {
        initials?.(canvas);
      }
      canvas.finish();
    }
  },
};
