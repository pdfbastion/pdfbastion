/**
 * `fromImages`: one page per image. JPEG and PNG are embedded as they are (JPEG bytes are not
 * re-encoded); WebP is decoded and embedded losslessly as PNG.
 */
import {
  clip,
  concatTransformationMatrix,
  drawObject,
  endPath,
  popGraphicsState,
  pushGraphicsState,
  rectangle,
} from '@cantoo/pdf-lib';

import type { OperationContext } from '../../api/plugin.ts';
import { PdfBastionError } from '../../errors.ts';
import type { CoreArgs } from '../../operations/core-schemas.ts';
import { marginSides, pageSizePoints } from '../page-sizes.ts';
import type { PdfLibDocument } from './document.ts';
import { embedImage, type ImageSource, orientationMatrix, POINTS_PER_PIXEL } from './images.ts';

type Args = CoreArgs<'fromImages'>;

/** Where a picture goes on its page, in points. @internal */
export interface Placement {
  readonly pageWidth: number;
  readonly pageHeight: number;
  /** The picture is larger than this area: clip to it. */
  readonly box: readonly [x: number, y: number, width: number, height: number] | undefined;
  readonly x: number;
  readonly y: number;
  readonly drawWidth: number;
  readonly drawHeight: number;
}

/** The page of a picture of `width` × `height` pixels, and its place on it. @internal */
export function placeOnPage(
  args: Pick<Args, 'pageSize' | 'orientation' | 'margin' | 'fit'>,
  width: number,
  height: number,
): Placement {
  const margin = marginSides(args.margin);
  let pageWidth: number;
  let pageHeight: number;
  if (args.pageSize === undefined || args.pageSize === 'image') {
    pageWidth = width * POINTS_PER_PIXEL + margin.left + margin.right;
    pageHeight = height * POINTS_PER_PIXEL + margin.top + margin.bottom;
  } else {
    [pageWidth, pageHeight] = pageSizePoints(args.pageSize);
    const landscape =
      args.orientation === 'landscape' ||
      ((args.orientation ?? 'auto') === 'auto' && width > height);
    if (landscape !== pageWidth > pageHeight && pageWidth !== pageHeight) {
      [pageWidth, pageHeight] = [pageHeight, pageWidth];
    }
  }
  const boxWidth = pageWidth - margin.left - margin.right;
  const boxHeight = pageHeight - margin.top - margin.bottom;
  if (boxWidth <= 0 || boxHeight <= 0) {
    throw new PdfBastionError('INVALID_ARGUMENT', 'The margins leave no room for the image.', {
      details: { pageWidth, pageHeight, margin },
    });
  }

  const fit = args.fit ?? 'contain';
  let drawWidth = boxWidth;
  let drawHeight = boxHeight;
  if (fit !== 'stretch') {
    const scale =
      fit === 'contain'
        ? Math.min(boxWidth / width, boxHeight / height)
        : Math.max(boxWidth / width, boxHeight / height);
    drawWidth = width * scale;
    drawHeight = height * scale;
  }
  const x = margin.left + (boxWidth - drawWidth) / 2;
  const y = margin.bottom + (boxHeight - drawHeight) / 2;
  return {
    pageWidth,
    pageHeight,
    box: fit === 'cover' ? [margin.left, margin.bottom, boxWidth, boxHeight] : undefined,
    x,
    y,
    drawWidth,
    drawHeight,
  };
}

/** @internal */
export async function fromImages(ctx: OperationContext<PdfLibDocument>, args: Args): Promise<void> {
  const pdf = ctx.doc.pdf;
  const images: { bytes: Uint8Array; source: ImageSource }[] = [];
  for (const [index, ref] of args.images.entries()) {
    const pages = await ctx.readImages(ref);
    for (const [n, bytes] of pages.entries()) {
      const label = `Image ${index + 1}${pages.length > 1 ? `, page ${n + 1}` : ''}`;
      images.push({ bytes, source: { label, details: { image: index + 1 } } });
    }
  }
  for (const [index, { bytes, source }] of images.entries()) {
    if (ctx.signal.aborted) return;
    ctx.progress(index / images.length);
    const { image, orientation, width, height } = await embedImage(pdf, bytes, source);

    const { pageWidth, pageHeight, box, x, y, drawWidth, drawHeight } = placeOnPage(
      args,
      width,
      height,
    );
    const page = pdf.addPage([pageWidth, pageHeight]);
    const name = page.node.newXObject('Image', image.ref);
    page.pushOperators(
      pushGraphicsState(),
      ...(box ? [rectangle(...box), clip(), endPath()] : []),
      concatTransformationMatrix(...orientationMatrix(orientation, x, y, drawWidth, drawHeight)),
      drawObject(name),
      popGraphicsState(),
    );
  }
}
