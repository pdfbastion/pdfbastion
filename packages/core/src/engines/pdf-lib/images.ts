/**
 * Images in pdf-lib documents: format detection from the bytes, EXIF orientation, embedding
 * (JPEG and PNG as they are, WebP converted to PNG). Shared by `fromImages`, `addImage`,
 * `watermark` and `signVisual`.
 */
import { type PDFDocument, PDFHexString, PDFRawStream, type PDFRef } from '@cantoo/pdf-lib';

import type { OperationContext } from '../../api/plugin.ts';
import type { InputRef, JsonValue } from '../../api/recipe.ts';
import { PdfBastionError } from '../../errors.ts';
import { heifFormat } from '../../runtime/heif.ts';
import { MAX_PIXELS } from '../image/limits.ts';
import type { PdfLibDocument } from './document.ts';

/** @internal */
export type ImageFormat = 'jpeg' | 'png' | 'webp';

/** How an image is named in error messages ("Image 2", "The watermark image"). @internal */
export interface ImageSource {
  readonly label: string;
  readonly details: Readonly<Record<string, JsonValue>>;
}

/** Images are laid out at 96 pixels per inch: 1 px = 0.75 pt. @internal */
export const POINTS_PER_PIXEL = 0.75;
/** Largest image accepted, in pixels (PNG and WebP are decoded in memory). */
const MAX_IMAGE_PIXELS = MAX_PIXELS;

function ascii(bytes: Uint8Array, start: number, length: number): string {
  return String.fromCharCode(...bytes.subarray(start, start + length));
}

/** File type from the first bytes; the file name or MIME type is never trusted. @internal */
export function detectImageFormat(bytes: Uint8Array, source: ImageSource): ImageFormat {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpeg';
  if (ascii(bytes, 0, 8) === '\x89PNG\r\n\x1a\n') return 'png';
  if (ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 4) === 'WEBP') return 'webp';
  const position = { details: source.details };
  const format = heifFormat(bytes);
  if (format !== undefined) {
    throw new PdfBastionError(
      'UNSUPPORTED_FEATURE',
      format === 'heic'
        ? `${source.label} is HEIC, which needs the package @pdfbastion/heic: install it and call use(heicPlugin), or convert the image to JPEG, PNG or WebP first.`
        : `${source.label} is AVIF, which is not supported: convert it to JPEG, PNG or WebP first.`,
      position,
    );
  }
  if (['II*\0', 'MM\0*'].includes(ascii(bytes, 0, 4))) {
    throw new PdfBastionError(
      'UNSUPPORTED_FEATURE',
      `${source.label} is TIFF, which needs the package @pdfbastion/tiff: install it and call use(tiffPlugin), or convert the image to JPEG, PNG or WebP first.`,
      position,
    );
  }
  throw new PdfBastionError(
    'INVALID_INPUT',
    `${source.label} is not a JPEG, PNG or WebP file.`,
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

function checkSize(size: { width: number; height: number } | undefined, source: ImageSource): void {
  if (!size || size.width === 0 || size.height === 0) {
    throw new PdfBastionError('INVALID_INPUT', `${source.label} has an invalid header.`, {
      details: source.details,
    });
  }
  if (size.width * size.height > MAX_IMAGE_PIXELS) {
    throw new PdfBastionError(
      'LIMIT_EXCEEDED',
      `${source.label} is ${size.width}×${size.height} pixels, above the ${MAX_IMAGE_PIXELS} pixel limit.`,
      { details: { limit: 'pixels', ...source.details, ...size, max: MAX_IMAGE_PIXELS } },
    );
  }
}

/** An image stored in a document, of pdf-lib or our own. @internal */
export interface StoredImage {
  readonly ref: PDFRef;
  readonly width: number;
  readonly height: number;
}

/** An image embedded in a document, with the EXIF orientation to apply when drawing it. @internal */
export interface EmbeddedImage {
  readonly image: StoredImage;
  /** EXIF orientation, 1–8 (1 = as stored). */
  readonly orientation: number;
  /** Displayed size in pixels (orientation applied). */
  readonly width: number;
  readonly height: number;
}

/** The pixels are stored as they are in the file when a PDF can read them. */
async function embedPng(pdf: PDFDocument, bytes: Uint8Array): Promise<StoredImage> {
  const { readPngPixels } = await import('../image/png.ts');
  const pixels = await readPngPixels(bytes);
  if (!pixels) return pdf.embedPng(bytes);
  const { width, height, bits, channels, palette, data } = pixels;
  const colors = channels === 3 ? 'DeviceRGB' : 'DeviceGray';
  const dict = pdf.context.obj({
    Type: 'XObject',
    Subtype: 'Image',
    Width: width,
    Height: height,
    BitsPerComponent: bits,
    ColorSpace: palette
      ? [
          'Indexed',
          'DeviceRGB',
          palette.length / 3 - 1,
          PDFHexString.of(
            Array.from(palette, (byte) => byte.toString(16).padStart(2, '0')).join(''),
          ),
        ]
      : colors,
    Filter: 'FlateDecode',
    // 15: each row says which filter of PNG it uses.
    DecodeParms: { Predictor: 15, Colors: channels, BitsPerComponent: bits, Columns: width },
    Length: data.length,
  });
  return { ref: pdf.context.register(PDFRawStream.of(dict, data)), width, height };
}

/**
 * Embed a JPEG (as is, EXIF orientation kept for drawing), PNG (pixels as is, but for transparency) or WebP (decoded and
 * embedded losslessly as PNG). Throws `INVALID_INPUT`, `UNSUPPORTED_FEATURE` (HEIC, TIFF) or
 * `LIMIT_EXCEEDED`.
 *
 * @internal
 */
export async function embedImage(
  pdf: PDFDocument,
  bytes: Uint8Array,
  source: ImageSource,
): Promise<EmbeddedImage> {
  const format = detectImageFormat(bytes, source);
  let image: StoredImage;
  let orientation = 1;
  try {
    if (format === 'jpeg') {
      image = await pdf.embedJpg(bytes);
      orientation = jpegOrientation(bytes);
    } else if (format === 'png') {
      checkSize(pngSize(bytes), source);
      image = await embedPng(pdf, bytes);
    } else {
      checkSize(webpSize(bytes), source);
      const { decodeWebp, encodeImage } = await import('../image/codecs.ts');
      image = await pdf.embedPng(await encodeImage(await decodeWebp(bytes), 'png', 100));
    }
  } catch (cause) {
    if (cause instanceof PdfBastionError) throw cause;
    throw new PdfBastionError(
      'INVALID_INPUT',
      `${source.label} (${format.toUpperCase()}) cannot be read.`,
      { details: source.details, cause },
    );
  }
  const turned = orientation >= 5;
  return {
    image,
    orientation,
    width: turned ? image.height : image.width,
    height: turned ? image.width : image.height,
  };
}

const embedded = new WeakMap<PDFDocument, Map<string, Promise<EmbeddedImage>>>();

/**
 * Embed a recipe input once per document: the same image drawn on many pages (watermark,
 * signature) is stored once.
 *
 * @internal
 */
export function embedImageInput(
  ctx: Pick<OperationContext<PdfLibDocument>, 'doc' | 'readInput'>,
  ref: InputRef,
  source: ImageSource,
): Promise<EmbeddedImage> {
  const pdf = ctx.doc.pdf;
  let cache = embedded.get(pdf);
  if (!cache) {
    cache = new Map();
    embedded.set(pdf, cache);
  }
  let pending = cache.get(ref.$input);
  if (!pending) {
    pending = ctx.readInput(ref).then((bytes) => embedImage(pdf, bytes, source));
    pending.catch(() => cache.delete(ref.$input));
    cache.set(ref.$input, pending);
  }
  return pending;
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
