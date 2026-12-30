/**
 * The directories of a TIFF file: one for each of its images. They are read before anything is
 * decoded, to count the pages, and to tell what is not a scan. Loaded with the plugin: keep it small.
 */
import { PdfBastionError } from '@pdfbastion/core';

/** `BigTIFF`, for files above 4 GB. */
const BIG = 43;
const LITTLE = 0x4949;

const TAG = {
  subfile: 254,
  width: 256,
  height: 257,
  bits: 258,
  compression: 259,
  photometric: 262,
  samples: 277,
  subDirectories: 330,
  dngVersion: 50_706,
} as const;

/** Bits of the `NewSubfileType` tag: a smaller version of another image, a transparency mask. */
const NOT_A_PAGE = 0b101;
const CMYK = 5;
/** Photometric values of the sensors of cameras: color filter array, linear raw. */
const SENSOR = new Set([32_803, 34_892]);
/** Compressions of the raw files of Sony, Nikon and Pentax. */
const RAW_COMPRESSION = new Set([32_767, 34_713, 65_535]);

/** @internal */
export interface TiffPage {
  /** Position among the images of the file, from 1. */
  readonly number: number;
  readonly width: number;
  readonly height: number;
  /** `line`: black and white, or a palette. */
  readonly kind: 'line' | 'gray' | 'color' | 'cmyk';
}

/** Whether a file starts as a TIFF. @internal */
export function isTiff(bytes: Uint8Array): boolean {
  if (bytes.length < 8) return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, 4);
  const order = view.getUint16(0);
  if (order !== LITTLE && order !== 0x4d4d) return false;
  const version = view.getUint16(2, order === LITTLE);
  return version === 42 || version === BIG;
}

function cut(): PdfBastionError {
  return new PdfBastionError('INVALID_INPUT', 'A TIFF file is damaged or cut before its end.');
}

function isCamera(tags: ReadonlyMap<number, number>): boolean {
  const reduced = (tags.get(TAG.subfile) ?? 0) & 1;
  return (
    tags.has(TAG.dngVersion) ||
    SENSOR.has(tags.get(TAG.photometric) ?? 0) ||
    RAW_COMPRESSION.has(tags.get(TAG.compression) ?? 0) ||
    // A preview first, and the picture itself in a directory of its own.
    (reduced === 1 && tags.has(TAG.subDirectories))
  );
}

/**
 * The pages of a file, without its thumbnails and masks. Throws `INVALID_INPUT` when it is damaged,
 * and `UNSUPPORTED_FEATURE` for the raw files of cameras, many of which are TIFF files that only
 * show a small preview.
 *
 * @internal
 */
export function readDirectories(bytes: Uint8Array): TiffPage[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const little = view.getUint16(0) === LITTLE;
  if (view.getUint16(2, little) === BIG) {
    throw new PdfBastionError('UNSUPPORTED_FEATURE', 'BigTIFF files are not read.');
  }
  const pages: (TiffPage & { readonly extra: boolean })[] = [];
  const seen = new Set<number>();
  let at = view.getUint32(4, little);
  while (at !== 0) {
    if (seen.has(at) || at + 2 > bytes.length) throw cut();
    seen.add(at);
    const count = view.getUint16(at, little);
    const end = at + 2 + count * 12;
    if (count === 0 || end + 4 > bytes.length) throw cut();
    /** The first value of each tag, when it is a number. */
    const tags = new Map<number, number>();
    for (let entry = at + 2; entry < end; entry += 12) {
      const type = view.getUint16(entry + 2, little);
      const values = view.getUint32(entry + 4, little);
      let place = entry + 8;
      // Several values that do not fit in the entry: it holds their address.
      if (values * (type === 3 ? 2 : 4) > 4) place = view.getUint32(place, little);
      if (place + 4 > bytes.length) continue;
      const value = type === 3 ? view.getUint16(place, little) : view.getUint32(place, little);
      tags.set(view.getUint16(entry, little), value);
    }
    if (isCamera(tags)) {
      throw new PdfBastionError(
        'UNSUPPORTED_FEATURE',
        'This is the raw file of a camera (DNG, NEF, ARW…), not a TIFF image: export it to JPEG first.',
      );
    }
    const photometric = tags.get(TAG.photometric) ?? 0;
    const samples = tags.get(TAG.samples) ?? 1;
    let kind: TiffPage['kind'] = 'color';
    if (photometric === CMYK) kind = 'cmyk';
    else if (photometric === 3 || (samples === 1 && (tags.get(TAG.bits) ?? 1) === 1)) kind = 'line';
    else if (samples === 1 && photometric <= 1) kind = 'gray';
    pages.push({
      number: seen.size,
      width: tags.get(TAG.width) ?? 0,
      height: tags.get(TAG.height) ?? 0,
      kind,
      extra: ((tags.get(TAG.subfile) ?? 0) & NOT_A_PAGE) !== 0,
    });
    at = view.getUint32(end, little);
  }
  const real = pages.filter(({ extra }) => !extra);
  if (pages.length === 0) throw cut();
  return real.length > 0 ? real : pages;
}
