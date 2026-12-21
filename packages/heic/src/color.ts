/**
 * Colors of photos. Those of iPhones are in Display P3, a wider space than the sRGB that readers
 * take the images of a PDF for: written as they are, they would look dull.
 */

/** How to go from the values of a picture to linear sRGB. @internal */
export interface ColorSpace {
  /** Three rows, for red, green and blue. */
  readonly matrix: readonly number[];
  /** From a value to light, both from 0 to 1. */
  readonly curve: (value: number) => number;
}

/** Color primaries of Display P3 in an `nclx` box (ISO 23091-2). */
const P3_PRIMARIES = 12;
/** Red, green and blue of Display P3 in XYZ, as in an ICC profile (white: D50). */
const DISPLAY_P3 = [0.51512, 0.2412, -0.00105, 0.29198, 0.69225, 0.04189, 0.1571, 0.06657, 0.78407];
/** From XYZ (white: D50) to linear sRGB. */
const XYZ_TO_SRGB = [
  3.1338561, -1.6168667, -0.4906146, -0.9787684, 1.9161415, 0.033454, 0.0719453, -0.2289914,
  1.4052427,
];

/** The descriptions of a file come first, before the picture. */
const HEAD = 1 << 20;

const at = (values: readonly number[], i: number): number => values[i] ?? 0;

const srgbCurve = (value: number): number =>
  value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;

function ascii(view: DataView, offset: number): string {
  let text = '';
  for (let i = 0; i < 4; i += 1) text += String.fromCharCode(view.getUint8(offset + i));
  return text;
}

/** From red, green and blue in XYZ, one after the other. `undefined` when they are those of sRGB. */
function toSrgbMatrix(primaries: readonly number[]): number[] | undefined {
  const matrix = Array.from({ length: 9 }, (_, i) => {
    const row = Math.floor(i / 3) * 3;
    const color = (i % 3) * 3;
    return [0, 1, 2].reduce(
      (sum, k) => sum + at(XYZ_TO_SRGB, row + k) * at(primaries, color + k),
      0,
    );
  });
  const same = matrix.every((value, i) => Math.abs(value - (i % 4 === 0 ? 1 : 0)) < 0.01);
  return same ? undefined : matrix;
}

/** The curve of an ICC profile, from its `rTRC` tag: `curv` or `para`. */
function profileCurve(tag: DataView): ColorSpace['curve'] {
  const fixed = (offset: number): number => tag.getInt32(offset) / 65536;
  const type = ascii(tag, 0);
  if (type === 'curv') {
    const count = tag.getUint32(8);
    if (count === 0) return (value) => value;
    if (count === 1) {
      const gamma = tag.getUint16(12) / 256;
      return (value) => value ** gamma;
    }
    return (value) => {
      const place = value * (count - 1);
      const low = Math.min(Math.floor(place), count - 2);
      const from = tag.getUint16(12 + low * 2);
      const to = tag.getUint16(14 + low * 2);
      return (from + (to - from) * (place - low)) / 65535;
    };
  }
  if (type === 'para') {
    const kind = tag.getUint16(8);
    const gamma = fixed(12);
    if (kind === 0) return (value) => value ** gamma;
    if (kind === 3) {
      const [a, b, c, d] = [fixed(16), fixed(20), fixed(24), fixed(28)];
      return (value) => (value >= d ? (a * value + b) ** gamma : c * value);
    }
  }
  return srgbCurve;
}

function readProfile(profile: DataView): ColorSpace | undefined {
  if (ascii(profile, 16) !== 'RGB ') return undefined;
  const tags = new Map<string, DataView>();
  for (let i = Math.min(profile.getUint32(128), 100) - 1; i >= 0; i -= 1) {
    const entry = 132 + i * 12;
    const start = profile.byteOffset + profile.getUint32(entry + 4);
    if (profile.getUint32(entry + 4) + profile.getUint32(entry + 8) > profile.byteLength) continue;
    tags.set(
      ascii(profile, entry),
      new DataView(profile.buffer, start, profile.getUint32(entry + 8)),
    );
  }
  const primaries = ['rXYZ', 'gXYZ', 'bXYZ'].flatMap((name) => {
    const tag = tags.get(name);
    return tag ? [8, 12, 16].map((offset) => tag.getInt32(offset) / 65536) : [];
  });
  if (primaries.length !== 9) return undefined;
  const curve = tags.get('rTRC');
  const matrix = toSrgbMatrix(primaries);
  return matrix && { matrix, curve: curve ? profileCurve(curve) : srgbCurve };
}

/**
 * The color space of a picture, from the first color box of its file. `undefined` for sRGB, and
 * for what cannot be read: the values are then kept as they are.
 *
 * @internal
 */
export function colorSpace(file: Uint8Array): ColorSpace | undefined {
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  const end = Math.min(file.length - 12, HEAD);
  for (let i = 4; i < end; i += 1) {
    if (file[i] !== 0x63 || ascii(view, i) !== 'colr') continue; // "c"
    const type = ascii(view, i + 4);
    if (type === 'nclx') {
      // A profile may follow, and says more.
      if (view.getUint16(i + 8) !== P3_PRIMARIES) continue;
      const matrix = toSrgbMatrix(DISPLAY_P3);
      return matrix && { matrix, curve: srgbCurve };
    }
    if (type !== 'prof' && type !== 'rICC') continue;
    const size = Math.min(view.getUint32(i - 4) - 12, file.length - i - 8);
    try {
      return readProfile(new DataView(file.buffer, file.byteOffset + i + 8, size));
    } catch (error) {
      if (error instanceof RangeError) return undefined; // cut or invalid profile
      throw error;
    }
  }
  return undefined;
}

const STEPS = 4096;

/** Converts RGBA pixels to sRGB, in place. @internal */
export function toSrgb(data: Uint8ClampedArray, { matrix, curve }: ColorSpace): void {
  const linear = Float32Array.from({ length: 256 }, (_, i) => curve(i / 255));
  const encoded = Uint8Array.from({ length: STEPS + 1 }, (_, i) => {
    const value = i / STEPS;
    return Math.round(
      255 * (value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055),
    );
  });
  const write = (value: number): number =>
    encoded[value <= 0 ? 0 : value >= 1 ? STEPS : Math.round(value * STEPS)] ?? 0;
  const [rr = 1, rg = 0, rb = 0, gr = 0, gg = 1, gb = 0, br = 0, bg = 0, bb = 1] = matrix;
  for (let i = 0; i < data.length; i += 4) {
    const r = linear[data[i] ?? 0] ?? 0;
    const g = linear[data[i + 1] ?? 0] ?? 0;
    const b = linear[data[i + 2] ?? 0] ?? 0;
    data[i] = write(rr * r + rg * g + rb * b);
    data[i + 1] = write(gr * r + gg * g + gb * b);
    data[i + 2] = write(br * r + bg * g + bb * b);
  }
}
