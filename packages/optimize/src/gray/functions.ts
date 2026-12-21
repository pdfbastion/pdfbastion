/**
 * PDF functions (ISO 32000-1 §7.10): sampled, exponential, stitching and calculator ones. They
 * give the color of spot inks and gradients, which `grayscale` turns into gray levels.
 */
import {
  PDFArray,
  type PDFContext,
  type PDFObject,
  PDFRawStream,
  PDFStream,
} from '@cantoo/pdf-lib';
import { dictOf, name, numberOf, resolve, streamBytes } from '@pdfbastion/core/internal/pdf-lib';

/** Input values to output values. */
export type PdfFunction = (input: readonly number[]) => number[];

const MAX_DEPTH = 8;

/** The numbers of an array, or `undefined` when it is not one of numbers only. */
export function numbersOf(context: PDFContext, value: PDFObject | undefined): number[] | undefined {
  const array = resolve(context, value);
  if (!(array instanceof PDFArray)) return undefined;
  const out: number[] = [];
  for (let i = 0; i < array.size(); i++) {
    const item = numberOf(context, array.get(i));
    if (item === undefined) return undefined;
    out.push(item);
  }
  return out;
}

const clamp = (value: number, low: number, high: number): number =>
  Math.min(Math.max(value, low), high);

/** Keep each value inside its `[low high]` pair of `range`. */
function clip(values: readonly number[], range: readonly number[]): number[] {
  return values.map((value, i) =>
    clamp(value, range[2 * i] ?? -Infinity, range[2 * i + 1] ?? Infinity),
  );
}

function interpolate(x: number, x0: number, x1: number, y0: number, y1: number): number {
  return x1 === x0 ? y0 : y0 + ((x - x0) * (y1 - y0)) / (x1 - x0);
}

/** Samples of `bits` bits each, packed without padding. */
export function unpackBits(bytes: Uint8Array, bits: number, count: number): Float64Array {
  const out = new Float64Array(count);
  let position = 0;
  for (let i = 0; i < count; i++) {
    let value = 0;
    for (let left = bits; left > 0;) {
      const offset = position & 7;
      const take = Math.min(8 - offset, left);
      const byte = bytes[position >> 3] ?? 0;
      value = value * 2 ** take + ((byte >> (8 - offset - take)) & ((1 << take) - 1));
      position += take;
      left -= take;
    }
    out[i] = value;
  }
  return out;
}

function sampled(
  context: PDFContext,
  stream: PDFStream,
  domain: number[],
  range: number[],
): PdfFunction | undefined {
  const dict = stream.dict;
  const size = numbersOf(context, dict.get(name('Size')));
  const bits = numberOf(context, dict.get(name('BitsPerSample')));
  const inputs = domain.length / 2;
  const outputs = range.length / 2;
  if (!size || size.length !== inputs || !bits || ![1, 2, 4, 8, 12, 16, 24, 32].includes(bits)) {
    return undefined;
  }
  // Interpolating reads 2^inputs samples: more inks than this is not worth supporting.
  if (inputs > 6 || size.some((n) => n < 1)) return undefined;
  const total = size.reduce((product, n) => product * n, outputs);
  if (total > 16_000_000) return undefined;
  const bytes = streamBytes(stream);
  if (!bytes) return undefined;
  const samples = unpackBits(bytes, bits, total);
  const encode = numbersOf(context, dict.get(name('Encode'))) ?? size.flatMap((n) => [0, n - 1]);
  const decode = numbersOf(context, dict.get(name('Decode'))) ?? range;
  const max = 2 ** bits - 1;
  return (input) => {
    const low: number[] = [];
    const part: number[] = [];
    for (let i = 0; i < inputs; i++) {
      const d0 = domain[2 * i] ?? 0;
      const d1 = domain[2 * i + 1] ?? 1;
      const last = (size[i] ?? 1) - 1;
      const at = clamp(
        interpolate(
          clamp(input[i] ?? 0, d0, d1),
          d0,
          d1,
          encode[2 * i] ?? 0,
          encode[2 * i + 1] ?? last,
        ),
        0,
        last,
      );
      const floor = Math.min(Math.floor(at), Math.max(0, last - 1));
      low.push(floor);
      part.push(at - floor);
    }
    const out = new Array<number>(outputs).fill(0);
    for (let corner = 0; corner < 1 << inputs; corner++) {
      let weight = 1;
      let index = 0;
      let step = 1;
      for (let i = 0; i < inputs; i++) {
        const up = (corner >> i) & 1;
        weight *= up ? (part[i] ?? 0) : 1 - (part[i] ?? 0);
        index += Math.min((low[i] ?? 0) + up, (size[i] ?? 1) - 1) * step;
        step *= size[i] ?? 1;
      }
      if (weight === 0) continue;
      for (let o = 0; o < outputs; o++) {
        out[o] = (out[o] ?? 0) + weight * (samples[index * outputs + o] ?? 0);
      }
    }
    return clip(
      out.map((value, o) => interpolate(value, 0, max, decode[2 * o] ?? 0, decode[2 * o + 1] ?? 1)),
      range,
    );
  };
}

type Token = string | number | Token[];

/** The program of a calculator function: nested lists of numbers and operator names. */
function parseProgram(source: string): Token[] | undefined {
  const tokens = source.replace(/%[^\r\n]*/g, ' ').match(/[{}]|[^\s{}]+/g) ?? [];
  const stack: Token[][] = [];
  let root: Token[] | undefined;
  for (const token of tokens) {
    if (token === '{') {
      if (stack.length > 32) return undefined;
      const block: Token[] = [];
      stack.at(-1)?.push(block);
      stack.push(block);
    } else if (token === '}') {
      const block = stack.pop();
      if (stack.length === 0) {
        root = block;
        break;
      }
    } else {
      const number = Number(token);
      stack.at(-1)?.push(Number.isNaN(number) ? token : number);
    }
  }
  return root;
}

const RADIANS = Math.PI / 180;

const UNARY: Readonly<Record<string, (a: number) => number>> = {
  abs: Math.abs,
  ceiling: Math.ceil,
  cos: (a) => Math.cos(a * RADIANS),
  cvi: Math.trunc,
  cvr: (a) => a,
  floor: Math.floor,
  ln: Math.log,
  log: Math.log10,
  neg: (a) => -a,
  round: (a) => Math.floor(a + 0.5),
  sin: (a) => Math.sin(a * RADIANS),
  sqrt: Math.sqrt,
  truncate: Math.trunc,
};

const BINARY: Readonly<Record<string, (a: number, b: number) => number>> = {
  add: (a, b) => a + b,
  sub: (a, b) => a - b,
  mul: (a, b) => a * b,
  div: (a, b) => a / b,
  idiv: (a, b) => Math.trunc(a / b),
  mod: (a, b) => a % b,
  exp: (a, b) => a ** b,
  atan: (a, b) => (Math.atan2(a, b) / RADIANS + 360) % 360,
  bitshift: (a, b) => (b >= 0 ? a << b : a >> -b),
};

const COMPARE: Readonly<Record<string, (a: number, b: number) => boolean>> = {
  eq: (a, b) => a === b,
  ne: (a, b) => a !== b,
  gt: (a, b) => a > b,
  ge: (a, b) => a >= b,
  lt: (a, b) => a < b,
  le: (a, b) => a <= b,
};

/** Runs a calculator program. It has no loop, so it always ends. Throws on a bad program. */
function runProgram(program: readonly Token[], stack: (number | boolean)[]): void {
  const pop = (): number | boolean => {
    const value = stack.pop();
    if (value === undefined) throw new Error('Stack underflow');
    return value;
  };
  const number = (): number => Number(pop());
  for (let i = 0; i < program.length; i++) {
    const token = program[i];
    if (stack.length > 200) throw new Error('Stack overflow');
    if (typeof token === 'number') {
      stack.push(token);
    } else if (Array.isArray(token)) {
      const next = program[i + 1];
      if (next === 'if') {
        if (pop() === true) runProgram(token, stack);
        i += 1;
      } else if (Array.isArray(next) && program[i + 2] === 'ifelse') {
        runProgram(pop() === true ? token : next, stack);
        i += 2;
      } else {
        throw new Error('Stray block');
      }
    } else if (token !== undefined) {
      const unary = Object.hasOwn(UNARY, token) ? UNARY[token] : undefined;
      const binary = Object.hasOwn(BINARY, token) ? BINARY[token] : undefined;
      const compare = Object.hasOwn(COMPARE, token) ? COMPARE[token] : undefined;
      if (unary) {
        stack.push(unary(number()));
      } else if (binary || compare) {
        const b = number();
        const a = number();
        stack.push(binary ? binary(a, b) : (compare?.(a, b) ?? false));
      } else if (token === 'true' || token === 'false') {
        stack.push(token === 'true');
      } else if (token === 'and' || token === 'or' || token === 'xor') {
        const b = pop();
        const a = pop();
        const bits =
          token === 'and'
            ? Number(a) & Number(b)
            : token === 'or'
              ? Number(a) | Number(b)
              : Number(a) ^ Number(b);
        stack.push(typeof a === 'boolean' ? bits !== 0 : bits);
      } else if (token === 'not') {
        const a = pop();
        stack.push(typeof a === 'boolean' ? !a : ~a);
      } else if (token === 'pop') {
        pop();
      } else if (token === 'dup') {
        const a = pop();
        stack.push(a, a);
      } else if (token === 'exch') {
        const b = pop();
        const a = pop();
        stack.push(b, a);
      } else if (token === 'copy') {
        const n = number();
        if (n < 0 || n > stack.length) throw new Error('Bad copy');
        stack.push(...stack.slice(stack.length - n));
      } else if (token === 'index') {
        const value = stack.at(-1 - number());
        if (value === undefined) throw new Error('Bad index');
        stack.push(value);
      } else if (token === 'roll') {
        const by = number();
        const n = number();
        if (n < 0 || n > stack.length) throw new Error('Bad roll');
        if (n > 0) {
          const part = stack.splice(stack.length - n);
          const shift = ((by % n) + n) % n;
          stack.push(...part.slice(n - shift), ...part.slice(0, n - shift));
        }
      } else {
        throw new Error(`Unknown operator ${token}`);
      }
    }
  }
}

/** A function object, or `undefined` when it is damaged or of an unknown kind. */
export function pdfFunction(
  context: PDFContext,
  value: PDFObject | undefined,
  depth = 0,
): PdfFunction | undefined {
  const object = resolve(context, value);
  const dict = dictOf(context, object);
  if (!dict || depth > MAX_DEPTH) return undefined;
  const domain = numbersOf(context, dict.get(name('Domain')));
  const range = numbersOf(context, dict.get(name('Range')));
  if (!domain || domain.length < 2) return undefined;
  switch (numberOf(context, dict.get(name('FunctionType')))) {
    case 0:
      return range && object instanceof PDFStream
        ? sampled(context, object, domain, range)
        : undefined;
    case 2: {
      const c0 = numbersOf(context, dict.get(name('C0'))) ?? [0];
      const c1 = numbersOf(context, dict.get(name('C1'))) ?? [1];
      const exponent = numberOf(context, dict.get(name('N'))) ?? 1;
      return (input) => {
        const power = clamp(input[0] ?? 0, domain[0] ?? 0, domain[1] ?? 1) ** exponent;
        const out = c0.map((from, i) => from + power * ((c1[i] ?? 0) - from));
        return range ? clip(out, range) : out;
      };
    }
    case 3: {
      const parts = resolve(context, dict.get(name('Functions')));
      const bounds = numbersOf(context, dict.get(name('Bounds'))) ?? [];
      const encode = numbersOf(context, dict.get(name('Encode'))) ?? [];
      if (!(parts instanceof PDFArray) || parts.size() === 0) return undefined;
      const functions: PdfFunction[] = [];
      for (let i = 0; i < parts.size(); i++) {
        const part = pdfFunction(context, parts.get(i), depth + 1);
        if (!part) return undefined;
        functions.push(part);
      }
      return (input) => {
        const x = clamp(input[0] ?? 0, domain[0] ?? 0, domain[1] ?? 1);
        let k = bounds.findIndex((bound) => x < bound);
        if (k < 0 || k >= functions.length) k = functions.length - 1;
        const from = k === 0 ? (domain[0] ?? 0) : (bounds[k - 1] ?? 0);
        const to = k === functions.length - 1 ? (domain[1] ?? 1) : (bounds[k] ?? 1);
        const at = interpolate(x, from, to, encode[2 * k] ?? 0, encode[2 * k + 1] ?? 1);
        const out = functions[k]?.([at]) ?? [];
        return range ? clip(out, range) : out;
      };
    }
    case 4: {
      if (!range || !(object instanceof PDFRawStream)) return undefined;
      const bytes = streamBytes(object);
      const program = bytes && parseProgram(new TextDecoder('latin1').decode(bytes));
      if (!program) return undefined;
      const outputs = range.length / 2;
      return (input) => {
        const stack: (number | boolean)[] = clip(input, domain);
        try {
          runProgram(program, stack);
        } catch {
          return new Array<number>(outputs).fill(0);
        }
        return clip(stack.slice(-outputs).map(Number), range);
      };
    }
    default:
      return undefined;
  }
}

/** The function of a gradient: one function, or one per color component. */
export function colorFunction(
  context: PDFContext,
  value: PDFObject | undefined,
): PdfFunction | undefined {
  const object = resolve(context, value);
  if (!(object instanceof PDFArray)) return pdfFunction(context, object);
  const parts: PdfFunction[] = [];
  for (let i = 0; i < object.size(); i++) {
    const part = pdfFunction(context, object.get(i));
    if (!part) return undefined;
    parts.push(part);
  }
  return parts.length === 0 ? undefined : (input) => parts.map((part) => part(input)[0] ?? 0);
}
