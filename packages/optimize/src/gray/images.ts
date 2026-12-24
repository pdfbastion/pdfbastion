/**
 * Images in gray. Pixels that can be read are written again with one gray channel; the others are
 * kept as they are stored, under a color space that gives gray.
 */
import type { PDFDict } from '@cantoo/pdf-lib';
import {
  decodePDFRawStream,
  PDFArray,
  type PDFContext,
  PDFName,
  PDFNumber,
  PDFRawStream,
  type PDFRef,
} from '@cantoo/pdf-lib';
import {
  decodeJpeg,
  dictOf,
  encodeJpeg,
  name,
  numberOf,
  resolve,
} from '@pdfbastion/core/internal/pdf-lib';

import { jpegComponents, unpredict } from '../samples.ts';
import { numbersOf, unpackBits } from './functions.ts';
import { CMYK, GRAY, graySpaceLike, readSpace, RGB, type Space } from './spaces.ts';

/** Above this many pixels, images are not decoded: it would need too much memory. */
const MAX_PIXELS = 100_000_000;
/** The loss of a second JPEG encoding does not show at this quality. */
const JPEG_QUALITY = 90;

const LOSSLESS = new Set([
  'FlateDecode',
  'Fl',
  'LZWDecode',
  'LZW',
  'ASCII85Decode',
  'A85',
  'ASCIIHexDecode',
  'AHx',
  'RunLengthDecode',
  'RL',
]);

/** Filters of a stream, in order, with their parameters. */
function filtersOf(
  context: PDFContext,
  dict: PDFDict,
): { name: string; parms: PDFDict | undefined }[] {
  const filter = resolve(context, dict.get(name('Filter')));
  const parms = resolve(context, dict.get(name('DecodeParms')));
  const filters = filter instanceof PDFArray ? filter.asArray() : filter ? [filter] : [];
  return filters.map((entry, i) => {
    const resolved = resolve(context, entry);
    return {
      name: resolved instanceof PDFName ? resolved.decodeText() : '',
      parms: dictOf(
        context,
        parms instanceof PDFArray ? parms.get(i) : i === 0 ? parms : undefined,
      ),
    };
  });
}

/** Samples of an image without loss, or `undefined` when they cannot be read. */
function samplesOf(
  context: PDFContext,
  stream: PDFRawStream,
  width: number,
  height: number,
  colors: number,
  bits: number,
): Uint8Array | undefined {
  const filters = filtersOf(context, stream.dict);
  if (!filters.every((filter) => LOSSLESS.has(filter.name))) return undefined;
  const rowBytes = Math.ceil((width * colors * bits) / 8);
  let data: Uint8Array;
  try {
    data = filters.length === 0 ? stream.getContents() : decodePDFRawStream(stream).decode();
  } catch {
    return undefined;
  }
  let predictor = 1;
  for (const [i, { parms }] of filters.entries()) {
    const value = numberOf(context, parms?.get(name('Predictor'))) ?? 1;
    if (value === 1) continue;
    // A predictor is undone after the whole chain: only right for its last filter.
    if (i !== filters.length - 1) return undefined;
    const matches =
      (numberOf(context, parms?.get(name('Colors'))) ?? 1) === colors &&
      (numberOf(context, parms?.get(name('BitsPerComponent'))) ?? 8) === bits &&
      (numberOf(context, parms?.get(name('Columns'))) ?? 1) === width;
    if (!matches || value < 10) return undefined;
    predictor = value;
  }
  if (predictor >= 10) {
    if (data.length < (rowBytes + 1) * height) return undefined;
    const pixel = Math.max(1, (colors * bits) >> 3);
    return unpredict(data, rowBytes / pixel, pixel, height);
  }
  return data.length < rowBytes * height ? undefined : data;
}

/** One gray byte per pixel. */
function toGray(
  data: Uint8Array,
  width: number,
  height: number,
  space: Space,
  bits: number,
  decode: readonly number[],
): Uint8Array {
  const out = new Uint8Array(width * height);
  const { size } = space;
  const max = 2 ** bits - 1;
  const rowBytes = Math.ceil((width * size * bits) / 8);
  const color = new Array<number>(size).fill(0);
  // Neighbors are often the same color: the last one is kept.
  const last = new Float64Array(size).fill(-1);
  let gray = 0;
  for (let y = 0; y < height; y++) {
    const start = y * rowBytes;
    const row =
      bits === 8
        ? data.subarray(start, start + rowBytes)
        : unpackBits(data.subarray(start, start + rowBytes), bits, width * size);
    for (let x = 0; x < width; x++) {
      let same = true;
      for (let c = 0; c < size; c++) {
        const sample = row[x * size + c] ?? 0;
        if (sample !== last[c]) {
          same = false;
          last[c] = sample;
        }
      }
      if (!same) {
        for (let c = 0; c < size; c++) {
          const low = decode[2 * c] ?? 0;
          color[c] = low + ((last[c] ?? 0) / max) * ((decode[2 * c + 1] ?? 1) - low);
        }
        gray = Math.round(space.gray(color) * 255);
      }
      out[y * width + x] = gray;
    }
  }
  return out;
}

/** Color spaces of ICC profiles, by the signature in their header. */
const PROFILES: Readonly<Record<string, Space>> = { GRAY: GRAY, 'RGB ': RGB, CMYK };

/**
 * The color space of a JPEG 2000 image without `/ColorSpace`: it is in the file itself, as a
 * number (sRGB or gray) or as an ICC profile.
 */
function jpxSpace(bytes: Uint8Array): Space | undefined {
  const text = new TextDecoder('latin1').decode(bytes.subarray(0, 4096));
  const box = text.indexOf('colr');
  if (box < 0) return undefined;
  const method = bytes[box + 4];
  if (method === 1) {
    const id = ((bytes[box + 9] ?? 0) << 8) | (bytes[box + 10] ?? 0);
    return id === 16 ? RGB : id === 17 ? GRAY : undefined;
  }
  return method === 2 ? PROFILES[text.slice(box + 23, box + 27)] : undefined;
}

/** Turns an image to gray. `false` when it had to be left as it is. */
export async function grayImage(
  context: PDFContext,
  ref: PDFRef,
  stream: PDFRawStream,
): Promise<boolean> {
  const { dict } = stream;
  const mask = resolve(context, dict.get(name('ImageMask')));
  if (mask !== undefined && mask.toString() === 'true') return true;
  const spaceObject = dict.get(name('ColorSpace'));
  const filters = filtersOf(context, dict);
  const last = filters.at(-1)?.name;
  let space: Space | undefined;
  if (spaceObject) space = readSpace(context, spaceObject);
  else if (last === 'JPXDecode') space = jpxSpace(stream.getContents());
  if (!space || space.size === 0) return false;
  if (space.kind === 'gray') return true;

  const width = numberOf(context, dict.get(name('Width'))) ?? 0;
  const height = numberOf(context, dict.get(name('Height'))) ?? 0;
  const bits = numberOf(context, dict.get(name('BitsPerComponent'))) ?? 8;
  const decode = numbersOf(context, dict.get(name('Decode')));
  const colorKey = resolve(context, dict.get(name('Mask'))) instanceof PDFArray;
  const readable =
    space.kind !== 'indexed' &&
    !colorKey &&
    width > 0 &&
    height > 0 &&
    width * height <= MAX_PIXELS &&
    [1, 2, 4, 8, 16].includes(bits);

  const write = (contents: Uint8Array, filter: 'DCTDecode' | undefined): void => {
    const next = dict.clone(context);
    const drop = ['Filter', 'DecodeParms', 'Length', 'DL', 'Decode', 'Intent', 'ColorSpace'];
    for (const key of drop) next.delete(name(key));
    next.set(name('ColorSpace'), name('DeviceGray'));
    next.set(name('BitsPerComponent'), PDFNumber.of(8));
    let out = PDFRawStream.of(next, contents);
    if (filter) next.set(name('Filter'), name(filter));
    else {
      next.set(name('Filter'), name('FlateDecode'));
      out = PDFRawStream.of(next, context.flateStream(contents).getContents());
    }
    grayMatte(context, next, space);
    context.assign(ref, out);
  };

  if (
    readable &&
    space.kind === 'rgb' &&
    filters.length === 1 &&
    last === 'DCTDecode' &&
    !decode &&
    !filters[0]?.parms
  ) {
    const jpeg = stream.getContents();
    if (jpegComponents(jpeg) === 3) {
      try {
        const image = await decodeJpeg(jpeg);
        if (image.width === width && image.height === height) {
          const { data } = image;
          for (let i = 0; i < data.length; i += 4) {
            const gray =
              0.3 * (data[i] ?? 0) + 0.59 * (data[i + 1] ?? 0) + 0.11 * (data[i + 2] ?? 0);
            data[i] = data[i + 1] = data[i + 2] = gray;
          }
          write(await encodeJpeg(image, JPEG_QUALITY, true), 'DCTDecode');
          return true;
        }
      } catch {
        // Damaged for our decoder: kept as stored, below.
      }
    }
  } else if (readable) {
    const samples = samplesOf(context, stream, width, height, space.size, bits);
    if (samples) {
      write(toGray(samples, width, height, space, bits, decode ?? space.range), undefined);
      return true;
    }
  }

  // Kept as stored. Lab samples cover other ranges than the inks that stand in for them.
  const like =
    space.kind === 'lab' && decode ? undefined : graySpaceLike(context, space, spaceObject);
  if (!like) return false;
  const next = dict.clone(context);
  next.set(name('ColorSpace'), like);
  context.assign(ref, PDFRawStream.of(next, stream.getContents()));
  return true;
}

/** The background color a soft mask was mixed with, now one gray value. */
function grayMatte(context: PDFContext, image: PDFDict, space: Space): void {
  const softMask = dictOf(context, image.get(name('SMask')));
  const matte = numbersOf(context, softMask?.get(name('Matte')));
  if (softMask && matte?.length === space.size && space.size > 1) {
    softMask.set(name('Matte'), context.obj([space.gray(matte)]));
  }
}
