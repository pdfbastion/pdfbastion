/**
 * `compress`: re-encode images as JPEG (MozJPEG), downsampled when they are drawn at more than the
 * target resolution, then drop the objects nothing uses. The file is saved with object streams.
 *
 * Only images that can be decoded exactly are touched: 8-bit gray or RGB (device or ICC based),
 * stored as JPEG or with Flate (no filter chains, no TIFF predictor), without a `/Decode` array, a
 * color-key mask or a use as a soft mask. An image is replaced only when the result is smaller.
 */
import {
  decodePDFRawStream,
  PDFArray,
  type PDFContext,
  PDFDict,
  type PDFDocument,
  PDFName,
  PDFNumber,
  type PDFObject,
  PDFRawStream,
  PDFRef,
} from '@cantoo/pdf-lib';
import type { OperationContext, OperationImplementation } from '@pdfbastion/core';
import type { OptimizeArgs } from '@pdfbastion/core/internal';
import {
  collectGarbage,
  decodeJpeg,
  encodeJpeg,
  type PdfLibDocument,
  type RgbaImage,
} from '@pdfbastion/core/internal/pdf-lib';

import { imagePlacements } from './placements.ts';

type Context = OperationContext<PdfLibDocument>;
type Level = NonNullable<OptimizeArgs<'compress'>['level']>;

/** Target resolution, JPEG quality, and whether lossless (Flate) images may become JPEG. */
export const PRESETS: Readonly<Record<Level, { dpi: number; quality: number; lossless: boolean }>> =
  {
    light: { dpi: 300, quality: 85, lossless: false },
    balanced: { dpi: 150, quality: 75, lossless: true },
    strong: { dpi: 96, quality: 60, lossless: true },
  };

/** Downsample only above the target by this factor: a few percent are not worth a resample. */
const DOWNSAMPLE_ABOVE = 1.2;
/** Keep the new image only if it saves at least this share of the old one. */
const MIN_SAVING = 0.05;
/** Images above this many pixels are left alone (decoding them would need too much memory). */
const MAX_PIXELS = 100_000_000;

const name = (value: string): PDFName => PDFName.of(value);

/** Gray (1) or RGB (3) channels of a color space compress can keep as is, else `undefined`. */
function channels(context: PDFContext, value: PDFObject | undefined): 1 | 3 | undefined {
  const space = value instanceof PDFRef ? context.lookup(value) : value;
  if (space === name('DeviceGray')) return 1;
  if (space === name('DeviceRGB')) return 3;
  if (space instanceof PDFArray && space.size() === 2 && space.get(0) === name('ICCBased')) {
    const profile = space.lookup(1);
    const n = profile instanceof PDFRawStream ? profile.dict.get(name('N')) : undefined;
    const count = n instanceof PDFNumber ? n.asNumber() : undefined;
    return count === 1 || count === 3 ? count : undefined;
  }
  return undefined;
}

/** Number of components in a JPEG's frame header, or `undefined` when there is none. */
function jpegComponents(bytes: Uint8Array): number | undefined {
  let i = 2;
  while (i + 9 < bytes.length) {
    if (bytes[i] !== 0xff) return undefined;
    const marker = bytes[i + 1] ?? 0;
    // SOF0–SOF15, except DHT (C4), JPG (C8) and DAC (CC).
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return bytes[i + 9];
    }
    const length = ((bytes[i + 2] ?? 0) << 8) | (bytes[i + 3] ?? 0);
    i += 2 + length;
  }
  return undefined;
}

/** References used as another image's `/SMask` or `/Mask`: they stay lossless. */
function maskRefs(pdf: PDFDocument): Set<string> {
  const masks = new Set<string>();
  for (const [, object] of pdf.context.enumerateIndirectObjects()) {
    if (!(object instanceof PDFRawStream)) continue;
    for (const key of ['SMask', 'Mask']) {
      const value = object.dict.get(name(key));
      if (value instanceof PDFRef) masks.add(value.toString());
    }
  }
  return masks;
}

/** Undo PNG row filters (predictors 10–15) in place of the filtered rows. */
function unpredict(data: Uint8Array, width: number, bpp: number, height: number): Uint8Array {
  const row = width * bpp;
  const out = new Uint8Array(row * height);
  for (let y = 0; y < height; y++) {
    const filter = data[y * (row + 1)];
    const src = y * (row + 1) + 1;
    const dst = y * row;
    for (let x = 0; x < row; x++) {
      const raw = data[src + x] ?? 0;
      const left = x >= bpp ? (out[dst + x - bpp] ?? 0) : 0;
      const up = y > 0 ? (out[dst - row + x] ?? 0) : 0;
      const upLeft = y > 0 && x >= bpp ? (out[dst - row + x - bpp] ?? 0) : 0;
      let value: number;
      switch (filter) {
        case 1:
          value = raw + left;
          break;
        case 2:
          value = raw + up;
          break;
        case 3:
          value = raw + ((left + up) >> 1);
          break;
        case 4: {
          const p = left + up - upLeft;
          const pa = Math.abs(p - left);
          const pb = Math.abs(p - up);
          const pc = Math.abs(p - upLeft);
          value = raw + (pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft);
          break;
        }
        default:
          value = raw;
      }
      out[dst + x] = value & 0xff;
    }
  }
  return out;
}

/** Gray or RGB samples to RGBA. */
function toRgba(samples: Uint8Array, count: 1 | 3, width: number, height: number): RgbaImage {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let p = 0; p < width * height; p++) {
    const r = samples[p * count] ?? 0;
    data[p * 4] = r;
    data[p * 4 + 1] = count === 1 ? r : (samples[p * count + 1] ?? 0);
    data[p * 4 + 2] = count === 1 ? r : (samples[p * count + 2] ?? 0);
    data[p * 4 + 3] = 255;
  }
  return { data, width, height };
}

/**
 * Resize by area averaging (each output pixel is the mean of the source area it covers, with
 * fractional edges): no ringing, and the right filter for shrinking. Alpha is set opaque.
 */
export function downsample(image: RgbaImage, width: number, height: number): RgbaImage {
  const { data, width: sw, height: sh } = image;
  const sx = sw / width;
  const sy = sh / height;
  // Horizontal pass: sw×sh → width×sh, three channels.
  const rows = new Float32Array(width * sh * 3);
  for (let x = 0; x < width; x++) {
    const start = x * sx;
    const end = start + sx;
    for (let s = Math.floor(start); s < Math.min(sw, Math.ceil(end)); s++) {
      const weight = (Math.min(end, s + 1) - Math.max(start, s)) / sx;
      if (weight <= 0) continue;
      for (let y = 0; y < sh; y++) {
        const from = (y * sw + s) * 4;
        const to = (y * width + x) * 3;
        rows[to] = (rows[to] ?? 0) + (data[from] ?? 0) * weight;
        rows[to + 1] = (rows[to + 1] ?? 0) + (data[from + 1] ?? 0) * weight;
        rows[to + 2] = (rows[to + 2] ?? 0) + (data[from + 2] ?? 0) * weight;
      }
    }
  }
  // Vertical pass: width×sh → width×height.
  const out = new Uint8ClampedArray(width * height * 4);
  const sum = new Float32Array(width * 3);
  for (let y = 0; y < height; y++) {
    sum.fill(0);
    const start = y * sy;
    const end = start + sy;
    for (let s = Math.floor(start); s < Math.min(sh, Math.ceil(end)); s++) {
      const weight = (Math.min(end, s + 1) - Math.max(start, s)) / sy;
      if (weight <= 0) continue;
      const row = s * width * 3;
      for (let i = 0; i < width * 3; i++) sum[i] = (sum[i] ?? 0) + (rows[row + i] ?? 0) * weight;
    }
    for (let x = 0; x < width; x++) {
      const to = (y * width + x) * 4;
      out[to] = Math.round(sum[x * 3] ?? 0);
      out[to + 1] = Math.round(sum[x * 3 + 1] ?? 0);
      out[to + 2] = Math.round(sum[x * 3 + 2] ?? 0);
      out[to + 3] = 255;
    }
  }
  return { data: out, width, height };
}

interface Candidate {
  readonly ref: PDFRef;
  readonly stream: PDFRawStream;
  readonly width: number;
  readonly height: number;
  readonly count: 1 | 3;
  readonly source: 'jpeg' | 'flate' | 'raw';
}

/** The image as compress may rewrite it, or `undefined` to leave it alone. */
function candidate(
  context: PDFContext,
  ref: PDFRef,
  stream: PDFRawStream,
  masks: Set<string>,
  lossless: boolean,
): Candidate | undefined {
  const dict = stream.dict;
  if (dict.get(name('Subtype')) !== name('Image') || masks.has(ref.toString())) return undefined;
  const number = (key: string): number | undefined => {
    const value = dict.lookup(name(key));
    return value instanceof PDFNumber ? value.asNumber() : undefined;
  };
  const width = number('Width') ?? 0;
  const height = number('Height') ?? 0;
  if (width < 1 || height < 1 || width * height > MAX_PIXELS) return undefined;
  if (number('BitsPerComponent') !== 8) return undefined;
  if (dict.has(name('Decode')) || dict.lookup(name('ImageMask')) !== undefined) return undefined;
  if (dict.lookup(name('Mask')) instanceof PDFArray) return undefined;
  const count = channels(context, dict.get(name('ColorSpace')));
  if (!count) return undefined;
  const filter = dict.lookup(name('Filter'));
  const only = filter instanceof PDFArray && filter.size() === 1 ? filter.lookup(0) : filter;
  if (only === name('DCTDecode')) {
    if (jpegComponents(stream.getContents()) !== count) return undefined;
    return { ref, stream, width, height, count, source: 'jpeg' };
  }
  if (!lossless) return undefined;
  if (only === undefined) return { ref, stream, width, height, count, source: 'raw' };
  if (only !== name('FlateDecode')) return undefined;
  const params = dict.lookup(name('DecodeParms'));
  const parms = params instanceof PDFArray ? params.lookup(0) : params;
  if (parms instanceof PDFDict) {
    const predictor = parms.lookup(name('Predictor'));
    const value = predictor instanceof PDFNumber ? predictor.asNumber() : 1;
    if (value !== 1 && value < 10) return undefined;
  }
  return { ref, stream, width, height, count, source: 'flate' };
}

async function decode(image: Candidate): Promise<RgbaImage | undefined> {
  if (image.source === 'jpeg') {
    const decoded = await decodeJpeg(image.stream.getContents());
    return decoded.width === image.width && decoded.height === image.height ? decoded : undefined;
  }
  let samples: Uint8Array =
    image.source === 'raw' ? image.stream.getContents() : decodePDFRawStream(image.stream).decode();
  const params = image.stream.dict.lookup(name('DecodeParms'));
  const parms = params instanceof PDFArray ? params.lookup(0) : params;
  const predictor = parms instanceof PDFDict ? parms.lookup(name('Predictor')) : undefined;
  if (predictor instanceof PDFNumber && predictor.asNumber() >= 10) {
    if (samples.length < (image.width * image.count + 1) * image.height) return undefined;
    samples = unpredict(samples, image.width, image.count, image.height);
  }
  if (samples.length < image.width * image.height * image.count) return undefined;
  return toRgba(samples, image.count, image.width, image.height);
}

/** Replace the image's stream with a JPEG one, keeping its other entries (mask, intent…). */
function replace(context: PDFContext, image: Candidate, jpeg: Uint8Array, out: RgbaImage): void {
  const dict = image.stream.dict.clone(context);
  for (const key of ['Filter', 'DecodeParms', 'Length', 'DL']) dict.delete(name(key));
  dict.set(name('Width'), PDFNumber.of(out.width));
  dict.set(name('Height'), PDFNumber.of(out.height));
  dict.set(name('Filter'), name('DCTDecode'));
  context.assign(image.ref, PDFRawStream.of(dict, jpeg));
}

/** @internal */
export const compress: OperationImplementation = {
  run: async (ctx, raw) => {
    const context = ctx as Context;
    const args = raw as OptimizeArgs<'compress'>;
    const preset = PRESETS[args.level ?? 'balanced'];
    const dpi = args.imageDpi ?? preset.dpi;
    const quality = args.imageQuality ?? preset.quality;
    const pdf = context.doc.pdf;
    // Images and fonts added by earlier steps are only written to the document on flush.
    await pdf.flush();
    const masks = maskRefs(pdf);
    const placements = imagePlacements(pdf);
    const images: Candidate[] = [];
    for (const [ref, object] of pdf.context.enumerateIndirectObjects()) {
      if (!(object instanceof PDFRawStream)) continue;
      const image = candidate(pdf.context, ref, object, masks, preset.lossless);
      if (image) images.push(image);
    }
    let failed = 0;
    for (const image of images) {
      if (context.signal.aborted) return;
      let decoded: RgbaImage | undefined;
      try {
        decoded = await decode(image);
      } catch {
        decoded = undefined;
      }
      if (!decoded) {
        failed++;
        continue;
      }
      let out = decoded;
      const drawn = placements.get(image.ref.toString());
      if (drawn && drawn.width > 0 && drawn.height > 0) {
        const effective = Math.min(
          (image.width * 72) / drawn.width,
          (image.height * 72) / drawn.height,
        );
        if (effective > dpi * DOWNSAMPLE_ABOVE) {
          const scale = dpi / effective;
          out = downsample(
            decoded,
            Math.max(1, Math.round(image.width * scale)),
            Math.max(1, Math.round(image.height * scale)),
          );
        }
      }
      const jpeg = await encodeJpeg(out, quality, image.count === 1);
      if (jpeg.length <= image.stream.getContentsSize() * (1 - MIN_SAVING)) {
        replace(pdf.context, image, jpeg, out);
      }
    }
    if (failed > 0) {
      context.warn(
        'IMAGES_NOT_COMPRESSED',
        `${failed} image${failed === 1 ? '' : 's'} could not be decoded and ${failed === 1 ? 'was' : 'were'} left as ${failed === 1 ? 'it was' : 'they were'}.`,
      );
    }
    // An incremental update keeps every object of the original file anyway.
    if (!context.doc.incremental) collectGarbage(pdf);
  },
};
