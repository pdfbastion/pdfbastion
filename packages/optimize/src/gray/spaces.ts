/**
 * Color spaces (ISO 32000-1 §8.6) as `grayscale` sees them: how many values a color has, and the
 * gray level it stands for, 0 (black) to 1 (white).
 */
import type { PDFDict } from '@cantoo/pdf-lib';
import {
  PDFArray,
  type PDFContext,
  PDFHexString,
  PDFName,
  type PDFObject,
  PDFRawStream,
  type PDFRef,
  PDFStream,
  PDFString,
} from '@cantoo/pdf-lib';
import { dictOf, name, numberOf, resolve, streamBytes } from '@pdfbastion/core/internal/pdf-lib';

import { numbersOf, pdfFunction } from './functions.ts';

/** A color space. */
export interface Space {
  readonly kind: 'gray' | 'rgb' | 'cmyk' | 'lab' | 'indexed' | 'tint' | 'pattern';
  /** Values of one color; 0 for patterns. */
  readonly size: number;
  /** The color set when the space is chosen. */
  readonly initial: readonly number[];
  /** Range of each value, as an image's samples cover it: `[low high]` pairs. */
  readonly range: readonly number[];
  readonly gray: (color: readonly number[]) => number;
  /** For `pattern`: the space of the color given to uncolored patterns. */
  readonly under?: Space;
}

const unit = (value: number): number => (value >= 0 ? Math.min(value, 1) : 0);

/** Gray level of a color, by the weights of the PDF specification (§10.3). */
export function rgbToGray(r: number, g: number, b: number): number {
  return unit(0.3 * unit(r) + 0.59 * unit(g) + 0.11 * unit(b));
}

function cmykToGray(c: number, m: number, y: number, k: number): number {
  return 1 - unit(0.3 * unit(c) + 0.59 * unit(m) + 0.11 * unit(y) + unit(k));
}

/** The gray of the same lightness, encoded as sRGB is. */
function lightnessToGray(lightness: number): number {
  const f = (lightness + 16) / 116;
  const y = f > 6 / 29 ? f ** 3 : (108 / 841) * (f - 4 / 29);
  return unit(y <= 0.003_130_8 ? 12.92 * y : 1.055 * y ** (1 / 2.4) - 0.055);
}

const UNIT = [0, 1];

export const GRAY: Space = {
  kind: 'gray',
  size: 1,
  initial: [0],
  range: UNIT,
  gray: ([g = 0]) => unit(g),
};
export const RGB: Space = {
  kind: 'rgb',
  size: 3,
  initial: [0, 0, 0],
  range: [...UNIT, ...UNIT, ...UNIT],
  gray: ([r = 0, g = 0, b = 0]) => rgbToGray(r, g, b),
};
export const CMYK: Space = {
  kind: 'cmyk',
  size: 4,
  initial: [0, 0, 0, 1],
  range: [...UNIT, ...UNIT, ...UNIT, ...UNIT],
  gray: ([c = 0, m = 0, y = 0, k = 0]) => cmykToGray(c, m, y, k),
};

/** The device space with this many values. */
export function spaceOfSize(size: number | undefined): Space | undefined {
  return size === 1 ? GRAY : size === 3 ? RGB : size === 4 ? CMYK : undefined;
}

/** Names of the device spaces, with their short forms in inline images. */
const NAMED: Readonly<Record<string, Space>> = {
  DeviceGray: GRAY,
  CalGray: GRAY,
  G: GRAY,
  DeviceRGB: RGB,
  CalRGB: RGB,
  RGB,
  DeviceCMYK: CMYK,
  CalCMYK: CMYK,
  CMYK,
};

/** Bytes of a lookup table: a string or a stream. */
function tableBytes(value: PDFObject | undefined): Uint8Array | undefined {
  if (value instanceof PDFHexString || value instanceof PDFString) return value.asBytes();
  return value instanceof PDFStream ? streamBytes(value) : undefined;
}

/**
 * Reads a color space. `resources` gives the meaning of names other than the device ones.
 * `undefined` when it is damaged or unknown.
 */
export function readSpace(
  context: PDFContext,
  value: PDFObject | undefined,
  resources?: PDFDict,
  depth = 0,
): Space | undefined {
  if (depth > 6) return undefined;
  const object = resolve(context, value);
  if (object instanceof PDFName) {
    const key = object.decodeText();
    if (Object.hasOwn(NAMED, key)) return NAMED[key];
    if (key === 'Pattern') return pattern(undefined);
    const named = dictOf(context, resources?.get(name('ColorSpace')))?.get(object);
    return named ? readSpace(context, named, resources, depth + 1) : undefined;
  }
  if (!(object instanceof PDFArray)) return undefined;
  const family = resolve(context, object.get(0));
  if (!(family instanceof PDFName)) return undefined;
  const read = (at: number): Space | undefined =>
    at < object.size() ? readSpace(context, object.get(at), resources, depth + 1) : undefined;
  switch (family.decodeText()) {
    case 'ICCBased': {
      const profile = dictOf(context, object.get(1));
      if (!profile) return undefined;
      const size = numberOf(context, profile.get(name('N')));
      const alternate = profile.get(name('Alternate'));
      const other = alternate && readSpace(context, alternate, resources, depth + 1);
      // A profile of Lab colors says so in its alternate space.
      return other?.kind === 'lab' && size === 3 ? other : spaceOfSize(size);
    }
    case 'Lab': {
      const own = numbersOf(context, dictOf(context, object.get(1))?.get(name('Range')));
      const range = own?.length === 4 ? own : [-100, 100, -100, 100];
      return {
        kind: 'lab',
        size: 3,
        initial: [0, 0, 0],
        range: [0, 100, ...range],
        gray: ([lightness = 0]) => lightnessToGray(lightness),
      };
    }
    case 'Indexed':
    case 'I': {
      const base = read(1);
      const last = numberOf(context, object.get(2));
      const table = tableBytes(resolve(context, object.get(3)));
      if (!base || base.size === 0 || base.kind === 'indexed') return undefined;
      if (last === undefined || !table) return undefined;
      const grays = Array.from({ length: Math.min(255, Math.max(0, last)) + 1 }, (_, index) =>
        base.gray(
          Array.from({ length: base.size }, (__, c) => {
            const low = base.range[2 * c] ?? 0;
            const high = base.range[2 * c + 1] ?? 1;
            return low + ((table[index * base.size + c] ?? 0) / 255) * (high - low);
          }),
        ),
      );
      return {
        kind: 'indexed',
        size: 1,
        initial: [0],
        range: [0, 255],
        gray: ([index = 0]) =>
          grays[Math.min(grays.length - 1, Math.max(0, Math.round(index)))] ?? 0,
      };
    }
    case 'Separation':
    case 'DeviceN': {
      const names = resolve(context, object.get(1));
      const size = names instanceof PDFArray ? names.size() : 1;
      const under = read(2);
      const tint = pdfFunction(context, object.get(3));
      if (!under || under.size === 0 || !tint || size < 1) return undefined;
      return {
        kind: 'tint',
        size,
        initial: new Array<number>(size).fill(1),
        range: Array.from({ length: size }, () => UNIT).flat(),
        gray: (color) => under.gray(tint(color)),
      };
    }
    case 'Pattern':
      return pattern(object.size() > 1 ? read(1) : undefined);
    default:
      return Object.hasOwn(NAMED, family.decodeText()) ? NAMED[family.decodeText()] : undefined;
  }
}

function pattern(under: Space | undefined): Space {
  return {
    kind: 'pattern',
    size: 0,
    initial: [],
    range: [],
    gray: () => 0,
    ...(under ? { under } : {}),
  };
}

/** The gray levels of an indexed space, as another one: the samples of the image stay as is. */
function indexedToGray(space: Space, context: PDFContext, last: number): PDFArray {
  const bytes = Uint8Array.from({ length: last + 1 }, (_, i) => Math.round(space.gray([i]) * 255));
  return context.obj([
    name('Indexed'),
    name('DeviceGray'),
    last,
    PDFHexString.of([...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')),
  ]);
}

/** A tint transform to gray, sampled on a grid. */
function sampledTint(context: PDFContext, space: Space): PDFRef {
  const side = { 1: 256, 2: 65, 3: 25, 4: 13 }[space.size] ?? 2;
  const total = side ** space.size;
  const bytes = new Uint8Array(total);
  for (let i = 0; i < total; i++) {
    const color: number[] = [];
    for (let c = 0, rest = i; c < space.size; c++, rest = Math.floor(rest / side)) {
      const low = space.range[2 * c] ?? 0;
      const high = space.range[2 * c + 1] ?? 1;
      color.push(low + ((rest % side) / (side - 1)) * (high - low));
    }
    bytes[i] = Math.round(space.gray(color) * 255);
  }
  return context.register(
    context.flateStream(bytes, {
      FunctionType: 0,
      Domain: Array.from({ length: space.size }, () => UNIT).flat(),
      Range: UNIT,
      Size: new Array<number>(space.size).fill(side),
      BitsPerSample: 8,
    }),
  );
}

const PROGRAMS: Partial<Record<Space['kind'], string>> = {
  rgb: '{ 0.11 mul exch 0.59 mul add exch 0.3 mul add }',
  cmyk: '{ 4 1 roll 0.11 mul exch 0.59 mul add exch 0.3 mul add add 1 exch sub dup 0 lt { pop 0 } if }',
};

/**
 * A color space whose samples are those of `space`, and whose colors are gray: for images kept as
 * they are stored. `undefined` when there is none (more than 4 inks).
 *
 * @param object The space as written in the file, for the length of an indexed table.
 */
export function graySpaceLike(
  context: PDFContext,
  space: Space,
  object: PDFObject | undefined,
): PDFObject | undefined {
  if (space.kind === 'gray') return name('DeviceGray');
  if (space.kind === 'indexed') {
    const array = resolve(context, object);
    const last = array instanceof PDFArray ? numberOf(context, array.get(2)) : undefined;
    return indexedToGray(space, context, Math.min(255, Math.max(0, last ?? 255)));
  }
  if (space.size < 1 || space.size > 4) return undefined;
  const program = PROGRAMS[space.kind];
  const tint = program
    ? context.register(
        context.stream(program, {
          FunctionType: 4,
          Domain: space.range as number[],
          Range: UNIT,
        }),
      )
    : sampledTint(context, space);
  if (space.size === 1) {
    return context.obj([name('Separation'), name('PBGray'), name('DeviceGray'), tint]);
  }
  const inks = Array.from({ length: space.size }, (_, i) => name(`PBGray${i + 1}`));
  return context.obj([name('DeviceN'), inks, name('DeviceGray'), tint]);
}

/** Whether a dictionary or stream is an image. */
export function isImage(value: PDFObject | undefined): value is PDFRawStream {
  return value instanceof PDFRawStream && value.dict.get(name('Subtype')) === name('Image');
}
