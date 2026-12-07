/**
 * `fromImages`: one page per image. JPEG and PNG are embedded as they are (JPEG bytes are not
 * re-encoded); WebP is decoded and embedded losslessly as PNG.
 */
import {
  clip,
  concatTransformationMatrix,
  drawObject,
  endPath,
  type PDFImage,
  popGraphicsState,
  pushGraphicsState,
  rectangle,
} from '@cantoo/pdf-lib';

import type { OperationContext } from '../../api/plugin.ts';
import { PdfBastionError } from '../../errors.ts';
import type { CoreArgs } from '../../operations/core-schemas.ts';
import type { JsonMargins } from '../../recipe/schema.ts';
import { MAX_PIXELS } from '../image/limits.ts';
import { pageSizePoints } from '../page-sizes.ts';
import type { PdfLibDocument } from './document.ts';

type Args = CoreArgs<'fromImages'>;
type Format = 'jpeg' | 'png' | 'webp';

/** Images are laid out at 96 pixels per inch: 1 px = 0.75 pt. */
const POINTS_PER_PIXEL = 0.75;
/** Largest image accepted, in pixels (PNG and WebP are decoded in memory). */
const MAX_IMAGE_PIXELS = MAX_PIXELS;

function ascii(bytes: Uint8Array, start: number, length: number): string {
  return String.fromCharCode(...bytes.subarray(start, start + length));
}

/** File type from the first bytes; the file name or MIME type is never trusted. @internal */
export function detectImageFormat(bytes: Uint8Array, index: number): Format {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpeg';
  if (ascii(bytes, 0, 8) === '\x89PNG\r\n\x1a\n') return 'png';
  if (ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 4) === 'WEBP') return 'webp';
  const position = { details: { image: index + 1 } };
  if (
    ascii(bytes, 4, 4) === 'ftyp' &&
    /^(heic|heix|hevc|hevx|mif1|msf1|avif)$/.test(ascii(bytes, 8, 4))
  ) {
    throw new PdfBastionError(
      'UNSUPPORTED_FEATURE',
      `Image ${index + 1} is HEIC/AVIF: decode it with the optional HEIC plugin first.`,
      position,
    );
  }
  throw new PdfBastionError(
    'INVALID_INPUT',
    `Image ${index + 1} is not a JPEG, PNG or WebP file.`,
    position,
  );
}

/**
 * EXIF orientation (1–8) of a JPEG, 1 when absent.
 *
 * @internal
 */
export function jpegOrientation(bytes: Uint8Array): number {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 2;
  while (offset + 4 <= bytes.length) {
    if (bytes[offset] !== 0xff) return 1;
    const marker = bytes[offset + 1] ?? 0;
    if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      offset += 2;
      continue;
    }
    if (marker === 0xda || marker === 0xd9) return 1; // image data starts: no EXIF before it
    const length = view.getUint16(offset + 2);
    if (marker === 0xe1 && ascii(bytes, offset + 4, 6) === 'Exif\0\0') {
      return exifOrientation(view, offset + 10, Math.min(bytes.length, offset + 2 + length));
    }
    offset += 2 + length;
  }
  return 1;
}

function exifOrientation(view: DataView, tiff: number, end: number): number {
  if (tiff + 8 > end) return 1;
  const order = view.getUint16(tiff);
  if (order !== 0x4949 && order !== 0x4d4d) return 1;
  const little = order === 0x4949;
  const ifd = tiff + view.getUint32(tiff + 4, little);
  if (ifd + 2 > end) return 1;
  const count = view.getUint16(ifd, little);
  for (let i = 0; i < count; i += 1) {
    const entry = ifd + 2 + i * 12;
    if (entry + 12 > end) return 1;
    if (view.getUint16(entry, little) === 0x0112) {
      const value = view.getUint16(entry + 8, little);
      return value >= 1 && value <= 8 ? value : 1;
    }
  }
  return 1;
}

/** Pixel size from a PNG header. @internal */
export function pngSize(bytes: Uint8Array): { width: number; height: number } | undefined {
  if (bytes.length < 24 || ascii(bytes, 12, 4) !== 'IHDR') return undefined;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return { width: view.getUint32(16), height: view.getUint32(20) };
}

/** Pixel size from a WebP header (lossy, lossless or extended). @internal */
export function webpSize(bytes: Uint8Array): { width: number; height: number } | undefined {
  if (bytes.length < 30) return undefined;
  const chunk = ascii(bytes, 12, 4);
  const at = (i: number): number => bytes[i] ?? 0;
  if (chunk === 'VP8X') {
    return {
      width: 1 + (at(24) | (at(25) << 8) | (at(26) << 16)),
      height: 1 + (at(27) | (at(28) << 8) | (at(29) << 16)),
    };
  }
  if (chunk === 'VP8 ') {
    return { width: (at(26) | (at(27) << 8)) & 0x3fff, height: (at(28) | (at(29) << 8)) & 0x3fff };
  }
  if (chunk === 'VP8L' && at(20) === 0x2f) {
    return {
      width: 1 + (at(21) | ((at(22) & 0x3f) << 8)),
      height: 1 + ((at(22) >> 6) | (at(23) << 2) | ((at(24) & 0x0f) << 10)),
    };
  }
  return undefined;
}

function checkSize(size: { width: number; height: number } | undefined, index: number): void {
  if (!size || size.width === 0 || size.height === 0) {
    throw new PdfBastionError('INVALID_INPUT', `Image ${index + 1} has an invalid header.`, {
      details: { image: index + 1 },
    });
  }
  if (size.width * size.height > MAX_IMAGE_PIXELS) {
    throw new PdfBastionError(
      'LIMIT_EXCEEDED',
      `Image ${index + 1} is ${size.width}×${size.height} pixels, above the ${MAX_IMAGE_PIXELS} pixel limit.`,
      { details: { limit: 'pixels', image: index + 1, ...size, max: MAX_IMAGE_PIXELS } },
    );
  }
}

async function embed(
  ctx: OperationContext<PdfLibDocument>,
  bytes: Uint8Array,
  index: number,
): Promise<{ image: PDFImage; orientation: number }> {
  const pdf = ctx.doc.pdf;
  const format = detectImageFormat(bytes, index);
  try {
    if (format === 'jpeg') {
      return { image: await pdf.embedJpg(bytes), orientation: jpegOrientation(bytes) };
    }
    if (format === 'png') {
      checkSize(pngSize(bytes), index);
      return { image: await pdf.embedPng(bytes), orientation: 1 };
    }
    checkSize(webpSize(bytes), index);
    const { decodeWebp, encodeImage } = await import('../image/codecs.ts');
    const png = await encodeImage(await decodeWebp(bytes), 'png', 100);
    return { image: await pdf.embedPng(png), orientation: 1 };
  } catch (cause) {
    if (cause instanceof PdfBastionError) throw cause;
    throw new PdfBastionError(
      'INVALID_INPUT',
      `Image ${index + 1} (${format.toUpperCase()}) cannot be read.`,
      { details: { image: index + 1 }, cause },
    );
  }
}

function margins(margin: JsonMargins | undefined): {
  top: number;
  right: number;
  bottom: number;
  left: number;
} {
  if (margin === undefined) return { top: 0, right: 0, bottom: 0, left: 0 };
  if (typeof margin === 'number')
    return { top: margin, right: margin, bottom: margin, left: margin };
  return {
    top: margin.top ?? 0,
    right: margin.right ?? 0,
    bottom: margin.bottom ?? 0,
    left: margin.left ?? 0,
  };
}

/**
 * Matrix drawing the stored image (unit square) upright into the box (x, y, w, h), w and h being
 * the displayed size, for an EXIF orientation.
 *
 * @internal
 */
export function orientationMatrix(
  orientation: number,
  x: number,
  y: number,
  w: number,
  h: number,
): [number, number, number, number, number, number] {
  switch (orientation) {
    case 2:
      return [-w, 0, 0, h, x + w, y];
    case 3:
      return [-w, 0, 0, -h, x + w, y + h];
    case 4:
      return [w, 0, 0, -h, x, y + h];
    case 5:
      return [0, -h, -w, 0, x + w, y + h];
    case 6:
      return [0, -h, w, 0, x, y + h];
    case 7:
      return [0, h, w, 0, x, y];
    case 8:
      return [0, h, -w, 0, x + w, y];
    default:
      return [w, 0, 0, h, x, y];
  }
}

/** @internal */
export async function fromImages(ctx: OperationContext<PdfLibDocument>, args: Args): Promise<void> {
  const pdf = ctx.doc.pdf;
  const margin = margins(args.margin);
  for (const [index, ref] of args.images.entries()) {
    if (ctx.signal.aborted) return;
    const { image, orientation } = await embed(ctx, await ctx.readInput(ref), index);
    const turned = orientation >= 5;
    const width = turned ? image.height : image.width;
    const height = turned ? image.width : image.height;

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

    const page = pdf.addPage([pageWidth, pageHeight]);
    const name = page.node.newXObject('Image', image.ref);
    page.pushOperators(
      pushGraphicsState(),
      ...(fit === 'cover'
        ? [rectangle(margin.left, margin.bottom, boxWidth, boxHeight), clip(), endPath()]
        : []),
      concatTransformationMatrix(...orientationMatrix(orientation, x, y, drawWidth, drawHeight)),
      drawObject(name),
      popGraphicsState(),
    );
  }
}
