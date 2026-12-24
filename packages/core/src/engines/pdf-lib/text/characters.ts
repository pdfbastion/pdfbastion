/**
 * The characters of a text, as the fonts of a PDF can write them. Shared by `fromText`,
 * `fromMarkdown` and `fromSvg`.
 */
import type { OperationContext } from '../../../api/plugin.ts';
import { PdfBastionError } from '../../../errors.ts';
import type { LoadedFont } from '../draw.ts';

type Ranges = readonly (readonly [number, number])[];

/**
 * Scripts whose letters change shape or order: Hebrew, Arabic and their neighbors, those of India,
 * Thai, Lao, Tibetan, Burmese and Khmer. Written letter by letter, they cannot be read.
 */
const COMPLEX: Ranges = [
  [0x0590, 0x109f],
  [0x1780, 0x17ff],
  [0xfb1d, 0xfdff],
  [0xfe70, 0xfefe],
  [0x10800, 0x11fff],
];

/** Characters that show nothing: control characters, joiners, marks of direction and variants. */
const INVISIBLE: Ranges = [
  [0x0000, 0x001f],
  [0x007f, 0x009f],
  [0x00ad, 0x00ad],
  [0x200b, 0x200f],
  [0x202a, 0x202e],
  [0x2060, 0x206f],
  [0xfe00, 0xfe0f],
  [0xfeff, 0xfeff],
];

const within = (code: number, ranges: Ranges): boolean =>
  ranges.some(([from, to]) => code >= from && code <= to);

/** What to write when a font lacks one of these, with the same meaning. */
const SIMILAR: Readonly<Record<string, string>> = {
  '\u2002': ' ',
  '\u2003': ' ',
  '\u2007': '\u00a0',
  '\u2009': ' ',
  '\u200a': ' ',
  '\u202f': '\u00a0',
  '\u205f': ' ',
  '\u3000': ' ',
  '\u2010': '-',
  '\u2011': '-',
  '\u2012': '-',
  '\u2015': '\u2014',
  '\u2212': '-',
  '\u2032': "'",
  '\u2033': '"',
};

const describe = (char: string): string =>
  `"${char}" (U+${(char.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, '0')})`;

/** Writes texts as fonts can, and remembers what they cannot. @internal */
export class Characters {
  readonly #replace: boolean;
  readonly #op: string;
  readonly #missing = new Set<string>();

  constructor(op: string, missing: 'error' | 'replace' | undefined) {
    this.#op = op;
    this.#replace = missing === 'replace';
  }

  readonly clean = (text: string, { characters, standard }: LoadedFont): string => {
    const has = (value: string): boolean => characters.has(value.codePointAt(0) ?? 0);
    let out = '';
    for (const char of text.replace(/\t/g, '    ')) {
      const code = char.codePointAt(0) ?? 0;
      const similar = SIMILAR[char];
      const complex = code >= 0x590 && within(code, COMPLEX);
      if (within(code, INVISIBLE)) continue;
      if (has(char) && !complex) {
        out += char;
      } else if (similar !== undefined && has(similar)) {
        out += similar;
      } else if (this.#replace) {
        this.#missing.add(char);
        if (has('?')) out += '?';
      } else {
        throw this.#error(char, complex, standard);
      }
    }
    return out;
  };

  #error(char: string, complex: boolean, standard: boolean): PdfBastionError {
    const why = complex
      ? 'belongs to a script that the library cannot write yet'
      : standard
        ? 'is not in the standard PDF fonts, which only cover Windows-1252: give a font file that has it'
        : 'is not in the font';
    return new PdfBastionError(
      'INVALID_ARGUMENT',
      `${this.#op}(): ${describe(char)} ${why}. missingCharacters: 'replace' writes "?" instead.`,
      { details: { character: char, codePoint: char.codePointAt(0) } },
    );
  }

  warn(ctx: Pick<OperationContext, 'warn'>): void {
    if (this.#missing.size === 0) return;
    const shown = [...this.#missing].slice(0, 10).map(describe).join(', ');
    const more = this.#missing.size > 10 ? ` and ${this.#missing.size - 10} more` : '';
    ctx.warn(
      'CHARACTERS_REPLACED',
      `Some characters cannot be written, and were replaced by "?": ${shown}${more}.`,
    );
  }
}

/** Files are in UTF-8, or in UTF-16 when their first bytes say so. @internal */
export function decodeText(bytes: Uint8Array, what = 'The text'): string {
  const [a, b] = bytes;
  const encoding =
    a === 0xff && b === 0xfe ? 'utf-16le' : a === 0xfe && b === 0xff ? 'utf-16be' : 'utf-8';
  try {
    return new TextDecoder(encoding, { fatal: true }).decode(bytes);
  } catch (cause) {
    throw new PdfBastionError(
      'INVALID_INPUT',
      `${what} is not in UTF-8: save the file in this encoding first.`,
      { cause },
    );
  }
}
