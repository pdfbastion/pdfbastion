/**
 * Gradients (ISO 32000-1 §8.7.4.5) in gray: their color function is sampled again, and the colors
 * written at the corners of a mesh are replaced one by one.
 */
import type { PDFDict } from '@cantoo/pdf-lib';
import {
  type PDFContext,
  type PDFObject,
  PDFRawStream,
  type PDFRef,
  PDFStream,
} from '@cantoo/pdf-lib';
import { dictOf, name, numberOf, resolve, streamBytes } from '@pdfbastion/core/internal/pdf-lib';

import { colorFunction, numbersOf } from './functions.ts';
import { readSpace, type Space } from './spaces.ts';

/** Samples of a gradient along its line, and along each side of a two-input one. */
const LINE = 1024;
const SIDE = 128;

class BitReader {
  readonly #bytes: Uint8Array;
  #position = 0;
  constructor(bytes: Uint8Array) {
    this.#bytes = bytes;
  }
  /** Whether this many bits are left. */
  has(bits: number): boolean {
    return this.#position + bits <= this.#bytes.length * 8;
  }
  read(bits: number): number {
    let value = 0;
    for (let left = bits; left > 0;) {
      const offset = this.#position & 7;
      const take = Math.min(8 - offset, left);
      const byte = this.#bytes[this.#position >> 3] ?? 0;
      value = value * 2 ** take + ((byte >> (8 - offset - take)) & ((1 << take) - 1));
      this.#position += take;
      left -= take;
    }
    return value;
  }
  align(): void {
    this.#position = (this.#position + 7) & ~7;
  }
}

class BitWriter {
  readonly #bytes: number[] = [];
  #free = 0;
  write(value: number, bits: number): void {
    for (let left = bits; left > 0;) {
      if (this.#free === 0) {
        this.#bytes.push(0);
        this.#free = 8;
      }
      const take = Math.min(this.#free, left);
      const part = Math.floor(value / 2 ** (left - take)) % 2 ** take;
      const last = this.#bytes.length - 1;
      this.#bytes[last] = (this.#bytes[last] ?? 0) | (part << (this.#free - take));
      this.#free -= take;
      left -= take;
    }
  }
  align(): void {
    this.#free = 0;
  }
  bytes(): Uint8Array {
    return Uint8Array.from(this.#bytes);
  }
}

/** The mesh with one gray value per corner, or `undefined` when it is damaged. */
function grayMesh(
  context: PDFContext,
  type: number,
  dict: PDFDict,
  bytes: Uint8Array,
  space: Space,
): { bytes: Uint8Array; decode: number[] } | undefined {
  const bitsOf = (key: string): number => numberOf(context, dict.get(name(key))) ?? 0;
  const coordinate = bitsOf('BitsPerCoordinate');
  const component = bitsOf('BitsPerComponent');
  const flags = type === 5 ? 0 : bitsOf('BitsPerFlag');
  const decode = numbersOf(context, dict.get(name('Decode')));
  if (coordinate < 1 || component < 1 || (type !== 5 && flags < 1)) return undefined;
  if (decode?.length !== 4 + 2 * space.size) return undefined;
  const reader = new BitReader(bytes);
  const writer = new BitWriter();
  const max = 2 ** component - 1;
  const copy = (bits: number): number => {
    const value = reader.read(bits);
    writer.write(value, bits);
    return value;
  };
  while (reader.has(flags + 2 * coordinate + component * space.size)) {
    const flag = flags > 0 ? copy(flags) & 3 : 0;
    let points = 1;
    let colors = 1;
    if (type >= 6) {
      points = (type === 6 ? 12 : 16) - (flag === 0 ? 0 : 4);
      colors = flag === 0 ? 4 : 2;
      if (!reader.has(points * 2 * coordinate + colors * component * space.size)) break;
    }
    for (let i = 0; i < points * 2; i++) copy(coordinate);
    for (let i = 0; i < colors; i++) {
      const color: number[] = [];
      for (let c = 0; c < space.size; c++) {
        const low = decode[4 + 2 * c] ?? 0;
        const high = decode[5 + 2 * c] ?? 1;
        color.push(low + (reader.read(component) / max) * (high - low));
      }
      writer.write(Math.round(space.gray(color) * max), component);
    }
    reader.align();
    writer.align();
  }
  return { bytes: writer.bytes(), decode: [...decode.slice(0, 4), 0, 1] };
}

/** The colors of a gradient as a sampled function to gray. */
function grayFunction(
  context: PDFContext,
  type: number,
  dict: PDFDict,
  space: Space,
): PDFRef | undefined {
  const color = colorFunction(context, dict.get(name('Function')));
  if (!color) return undefined;
  const own = numbersOf(context, dict.get(name('Domain')));
  const decode = numbersOf(context, dict.get(name('Decode')));
  const domain = type >= 4 ? decode?.slice(4, 6) : own;
  const [x0 = 0, x1 = 1, y0 = 0, y1 = 1] = domain ?? [];
  const byte = (input: number[]): number => Math.round(space.gray(color(input)) * 255);
  let samples: Uint8Array;
  if (type === 1) {
    samples = new Uint8Array(SIDE * SIDE);
    for (let y = 0; y < SIDE; y++) {
      for (let x = 0; x < SIDE; x++) {
        samples[y * SIDE + x] = byte([
          x0 + (x / (SIDE - 1)) * (x1 - x0),
          y0 + (y / (SIDE - 1)) * (y1 - y0),
        ]);
      }
    }
  } else {
    samples = Uint8Array.from({ length: LINE }, (_, i) =>
      byte([x0 + (i / (LINE - 1)) * (x1 - x0)]),
    );
  }
  return context.register(
    context.flateStream(samples, {
      FunctionType: 0,
      Domain: type === 1 ? [x0, x1, y0, y1] : [x0, x1],
      Range: [0, 1],
      Size: type === 1 ? [SIDE, SIDE] : [LINE],
      BitsPerSample: 8,
    }),
  );
}

/**
 * Turns a gradient to gray, in place. `false` when it had to be left as it is.
 *
 * @param entry The shading as its owner holds it: a reference, or the object itself.
 */
export function grayShading(
  context: PDFContext,
  entry: PDFObject | undefined,
  resources: PDFDict | undefined,
): boolean {
  const object = resolve(context, entry);
  const dict = dictOf(context, object);
  if (!dict) return true;
  const space = readSpace(context, dict.get(name('ColorSpace')), resources);
  if (!space || space.size === 0) return false;
  if (space.kind === 'gray') return true;
  const type = numberOf(context, dict.get(name('ShadingType'))) ?? 0;
  if (dict.has(name('Function'))) {
    const tint = grayFunction(context, type, dict, space);
    if (!tint) return false;
    dict.set(name('Function'), tint);
  } else {
    const bytes = object instanceof PDFStream ? streamBytes(object) : undefined;
    const mesh = bytes && type >= 4 ? grayMesh(context, type, dict, bytes, space) : undefined;
    const ref = object && context.getObjectRef(object);
    if (!mesh || !ref) return false;
    const next = context.flateStream(mesh.bytes);
    const clone = dict.clone(context);
    clone.delete(name('DecodeParms'));
    clone.set(name('Filter'), name('FlateDecode'));
    clone.set(name('Decode'), context.obj(mesh.decode));
    finish(clone);
    context.assign(ref, PDFRawStream.of(clone, next.getContents()));
    return true;
  }
  finish(dict);
  return true;

  function finish(target: PDFDict): void {
    const background = numbersOf(context, target.get(name('Background')));
    if (background && space) target.set(name('Background'), context.obj([space.gray(background)]));
    target.set(name('ColorSpace'), name('DeviceGray'));
  }
}
