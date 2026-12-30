/** The parts of a document that `toMarkdown()` knows. */
import type { Piece } from './page.ts';

/** Text on one line. */
export type Line = readonly Piece[];

/** A paragraph, or a title. @internal */
export interface TextBlock {
  readonly kind: 'text';
  readonly lines: readonly Line[];
  /** Lines (by index) that start on a new line in the document too: addresses, verses. */
  readonly breaks: ReadonlySet<number>;
  /** Level of a title, 1 to 6, when the tags give it. */
  readonly level?: number;
  readonly quote?: boolean;
}

/** @internal */
export interface ListItem {
  readonly depth: number;
  /** `-`, `1.`, `1)`. */
  readonly marker: string;
  readonly lines: readonly Line[];
}

/** @internal */
export interface ListBlock {
  readonly kind: 'list';
  readonly items: readonly ListItem[];
}

/** @internal */
export interface TableBlock {
  readonly kind: 'table';
  /** Rows of cells; the first row is the header. */
  readonly rows: readonly (readonly (readonly Line[])[])[];
  /** Page where it starts, from 1. */
  readonly page?: number;
}

/** @internal */
export interface CodeBlock {
  readonly kind: 'code';
  readonly text: string;
}

/** @internal */
export type Block = TextBlock | ListBlock | TableBlock | CodeBlock;

/** @internal */
export const lineText = (line: Line): string =>
  line.map(({ text, space }, i) => (space && i > 0 ? ` ${text}` : text)).join('');

/** The marker at the start of an item. */
export interface Marker {
  readonly marker: string;
  /** Characters to leave out of the text. */
  readonly length: number;
  /** Number of the item, for an ordered list. */
  readonly number: number | undefined;
}

const BULLET = /^[•◦▪▫●○■□‣⁃∙·➢➤✓✔❖\uf0b7\uf0a7\uf0d8\uf0fc\uf076](?=\s|$)/;
const DASH = /^[-–—*o](?=\s)/;
const NUMBER = /^\(?(\d{1,3})([.)])(?=\s|$)/;
const LETTER = /^\(?([a-zA-Z]|[ivxIVX]{2,4})[.)](?=\s)/;

/** @internal */
export function markerOf(text: string): Marker | undefined {
  if (BULLET.test(text) || DASH.test(text)) return { marker: '-', length: 1, number: undefined };
  const number = NUMBER.exec(text);
  if (number?.[1] !== undefined) {
    const value = Number(number[1]);
    return { marker: `${value}${number[2] ?? '.'}`, length: number[0].length, number: value };
  }
  // Markdown has no letters for its items: they stay in the text.
  if (LETTER.test(text)) return { marker: '-', length: 0, number: undefined };
  return undefined;
}

/** The line without its first `length` characters, nor the spaces after them. @internal */
export function withoutStart(line: Line, length: number): Line {
  const out: Piece[] = [];
  let left = length;
  for (const piece of line) {
    const text = left > 0 ? piece.text.slice(left).trimStart() : piece.text;
    left = Math.max(0, left - piece.text.length);
    if (text !== '') out.push(text === piece.text ? piece : { ...piece, text });
  }
  return out;
}
