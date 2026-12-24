/**
 * Text extraction and search with PDFium. Positions are in the public frame: points from the
 * top-left corner of the page as displayed (crop box and `/Rotate` applied), y down.
 */
import type { WrappedPdfiumModule } from '@embedpdf/pdfium';

import type { Rect } from '../../api/geometry.ts';
import type { SearchHit } from '../../api/document.ts';
import type { TextRun } from '../../api/results.ts';
import { PdfBastionError } from '../../errors.ts';
import { findAll, queryMatcher, type Span, type TextMatcher } from '../../runtime/text-pattern.ts';
import { live, loaded, type PdfiumDocument } from './adapter.ts';

/** A box in the page's user space (y up). @internal */
export interface UserBox {
  readonly left: number;
  readonly bottom: number;
  readonly right: number;
  readonly top: number;
}

/** Maps a user-space point to the public frame. @internal */
export type ToPublic = (x: number, y: number) => readonly [number, number];

/** Which way a line of text runs in user space, in quarter turns counterclockwise from +x. */
type Direction = 0 | 1 | 2 | 3;

/** One character of a page, as PDFium reads it. */
interface PageChar {
  readonly text: string;
  /**
   * Box in the page's user space; `undefined` for characters PDFium generates (spaces, line
   * breaks).
   */
  readonly box: UserBox | undefined;
  /** Slanted text takes the nearest direction. */
  readonly direction: Direction;
  /** Where the baseline crosses the axis perpendicular to `direction`, in user space. */
  readonly baseline: number;
  /** Font size as displayed, in points: the `Tf` size scaled by the text matrix. */
  readonly size: number;
  /** A line break, written or generated. */
  readonly lineBreak: boolean;
}

/** Device coordinates are integers: map at this many units per point, then divide. */
const PRECISION = 100;

/** Characters whose baselines are this close, in points, are on one line. */
const SAME_BASELINE = 0.5;

/** Text render mode of invisible text (PDF 32000-1, table 106). */
const INVISIBLE = 3;

/** How far a line of text reaches above and below its baseline, as a share of the font size. */
const ABOVE = 0.95;
const BELOW = 0.25;

/** Glyph boxes thinner than this share of the font size are empty glyphs. */
const FLAT = 0.02;

/** Runs `read` with a page and its text open. `pointer` is the document. @internal */
export function withTextPage<T>(
  doc: PdfiumDocument,
  index: number,
  read: (m: WrappedPdfiumModule, page: number, textPage: number, pointer: number) => T,
): T {
  const m = loaded();
  const pointer = live(doc);
  const page = m.FPDF_LoadPage(pointer, index);
  if (!page) {
    throw new PdfBastionError('CORRUPT_FILE', `Page ${index + 1} cannot be read.`, {
      details: { page: index + 1 },
    });
  }
  try {
    const textPage = m.FPDFText_LoadPage(page);
    if (!textPage) {
      throw new PdfBastionError('CORRUPT_FILE', `The text of page ${index + 1} cannot be read.`, {
        details: { page: index + 1 },
      });
    }
    try {
      return read(m, page, textPage, pointer);
    } finally {
      m.FPDFText_ClosePage(textPage);
    }
  } finally {
    m.FPDF_ClosePage(page);
  }
}

/** Plain text of a page: lines separated by `\n`. @internal */
export function pageText(doc: PdfiumDocument, index: number): string {
  return withTextPage(doc, index, (m, _page, textPage) => {
    const count = m.FPDFText_CountChars(textPage);
    if (count <= 0) return '';
    const bytes = (count + 1) * 2;
    const buffer = m.pdfium.wasmExports.malloc(bytes);
    try {
      m.FPDFText_GetText(textPage, 0, count, buffer);
      return normalize(m.pdfium.UTF16ToString(buffer));
    } finally {
      m.pdfium.wasmExports.free(buffer);
    }
  });
}

/** Line breaks as `\n`, no trailing spaces on lines, no NUL characters. */
function normalize(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/\0/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .trimEnd();
}

/** The page's user space → public frame mapping, from three points PDFium maps for us. @internal */
export function publicMapping(m: WrappedPdfiumModule, page: number, memory: number): ToPublic {
  const width = m.FPDF_GetPageWidthF(page);
  const height = m.FPDF_GetPageHeightF(page);
  const device = (x: number, y: number): [number, number] => {
    m.FPDF_PageToDevice(
      page,
      0,
      0,
      Math.round(width * PRECISION),
      Math.round(height * PRECISION),
      0,
      x,
      y,
      memory,
      memory + 4,
    );
    return [
      m.pdfium.getValue(memory, 'i32') / PRECISION,
      m.pdfium.getValue(memory + 4, 'i32') / PRECISION,
    ];
  };
  const unit = 1000;
  const [ox, oy] = device(0, 0);
  const [xx, xy] = device(unit, 0);
  const [yx, yy] = device(0, unit);
  const a = (xx - ox) / unit;
  const b = (xy - oy) / unit;
  const c = (yx - ox) / unit;
  const d = (yy - oy) / unit;
  return (x, y) => [a * x + c * y + ox, b * x + d * y + oy];
}

type CharLine = Pick<PageChar, 'direction' | 'baseline' | 'size'>;

/**
 * The direction, baseline and displayed size of a character, from its text matrix and origin. The
 * matrix rather than `FPDFText_GetCharAngle`, which mirrored and slanted glyphs mislead. `memory`
 * holds at least 24 bytes. @internal
 */
export function charLine(
  m: WrappedPdfiumModule,
  textPage: number,
  index: number,
  memory: number,
): CharLine {
  const fontSize = m.FPDFText_GetFontSize(textPage, index);
  let size = Math.abs(fontSize);
  let direction: Direction = 0;
  if (m.FPDFText_GetMatrix(textPage, index, memory)) {
    // Glyphs advance along the matrix's x axis, backwards when the font size is negative.
    const sign = fontSize < 0 ? -1 : 1;
    const x = sign * m.pdfium.getValue(memory, 'float');
    const y = sign * m.pdfium.getValue(memory + 4, 'float');
    if (Math.abs(x) >= Math.abs(y)) direction = x < 0 ? 2 : 0;
    else direction = y < 0 ? 3 : 1;
    // The glyph height, perpendicular to the baseline: stretched or slanted glyphs keep their size.
    const upX = m.pdfium.getValue(memory + 8, 'float');
    const upY = m.pdfium.getValue(memory + 12, 'float');
    const scale = Math.abs(x * upY - y * upX) / Math.hypot(x, y);
    if (scale > 0) size *= scale;
  }
  const located = m.FPDFText_GetCharOrigin(textPage, index, memory, memory + 8);
  const across = direction % 2 === 0 ? memory + 8 : memory;
  return { direction, baseline: located ? m.pdfium.getValue(across, 'double') : NaN, size };
}

/** Whether a character is written without being drawn, as OCR does over the picture of a page. @internal */
export function isInvisible(m: WrappedPdfiumModule, textPage: number, index: number): boolean {
  const object = m.FPDFText_GetTextObject(textPage, index);
  return object !== 0 && m.FPDFTextObj_GetTextRenderMode(object) === INVISIBLE;
}

/**
 * The box to use for a character, given the box of its glyph.
 *
 * OCR writes invisible text over a picture, often with a font whose glyphs are empty: their boxes
 * are flat, and say nothing about where the letters are in the picture. Such a character gets the
 * whole height of its line, so `search()` shows the word and `redact()` covers it. @internal
 */
export function lineBox(glyph: UserBox, line: CharLine, invisible: boolean): UserBox {
  const { direction, baseline, size } = line;
  const flat = along(glyph, direction);
  if (!invisible && flat.top - flat.bottom > size * FLAT) return glyph;
  if (!Number.isFinite(baseline) || size <= 0) return glyph;
  return lineBand(glyph, line, ABOVE, BELOW);
}

/** The glyph box, made as high as a part of its line: shares of the font size from the baseline. @internal */
export function lineBand(glyph: UserBox, line: CharLine, above: number, below: number): UserBox {
  const { direction, baseline, size } = line;
  // `up` is +y or +x in user space, or the opposite, depending on the way the text runs.
  const up = direction === 0 || direction === 3 ? 1 : -1;
  const ends = [baseline + up * above * size, baseline - up * below * size];
  const [low, high] = [Math.min(...ends), Math.max(...ends)];
  const full =
    direction % 2 === 0
      ? { left: glyph.left, right: glyph.right, bottom: low, top: high }
      : { left: low, right: high, bottom: glyph.bottom, top: glyph.top };
  return union(glyph, full) ?? glyph;
}

/** The box of a character, or undefined when it has none or is not in the file. @internal */
export function charBox(
  m: WrappedPdfiumModule,
  textPage: number,
  index: number,
  memory: number,
): UserBox | undefined {
  if (
    m.FPDFText_IsGenerated(textPage, index) ||
    !m.FPDFText_GetCharBox(textPage, index, memory, memory + 8, memory + 16, memory + 24)
  ) {
    return undefined;
  }
  const [left, right, bottom, top] = [0, 8, 16, 24].map((offset) =>
    m.pdfium.getValue(memory + offset, 'double'),
  ) as [number, number, number, number];
  return right > left || top > bottom ? { left, bottom, right, top } : undefined;
}

function readChars(doc: PdfiumDocument, index: number): { chars: PageChar[]; toPublic: ToPublic } {
  return withTextPage(doc, index, (m, page, textPage) => {
    const count = m.FPDFText_CountChars(textPage);
    // Four doubles for a box.
    const memory = m.pdfium.wasmExports.malloc(32);
    try {
      const toPublic = publicMapping(m, page, memory);
      const chars: PageChar[] = [];
      for (let i = 0; i < count; i++) {
        const code = m.FPDFText_GetUnicode(textPage, i);
        const text = code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
        const lineBreak = text === '\r' || text === '\n';
        let box = lineBreak ? undefined : charBox(m, textPage, i, memory);
        const line = charLine(m, textPage, i, memory);
        // Spaces are flat in every font: the characters around them give the line its height.
        if (box && text.trim() !== '') box = lineBox(box, line, isInvisible(m, textPage, i));
        chars.push({ text, box, lineBreak, ...line });
      }
      return { chars, toPublic };
    } finally {
      m.pdfium.wasmExports.free(memory);
    }
  });
}

function union(a: UserBox | undefined, b: UserBox | undefined): UserBox | undefined {
  if (!a) return b;
  if (!b) return a;
  return {
    left: Math.min(a.left, b.left),
    bottom: Math.min(a.bottom, b.bottom),
    right: Math.max(a.right, b.right),
    top: Math.max(a.top, b.top),
  };
}

const round = (value: number): number => Math.round(value * 100) / 100;

/** A user-space box in the public frame, rounded to 0.01 point. */
function toRect(box: UserBox, toPublic: ToPublic): Rect {
  const corners = [
    toPublic(box.left, box.bottom),
    toPublic(box.right, box.bottom),
    toPublic(box.left, box.top),
    toPublic(box.right, box.top),
  ];
  const xs = corners.map(([x]) => x);
  const ys = corners.map(([, y]) => y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return {
    x: round(x),
    y: round(y),
    width: round(Math.max(...xs) - x),
    height: round(Math.max(...ys) - y),
  };
}

/** Characters of one line, read so far. */
interface Line extends Pick<PageChar, 'direction' | 'baseline'> {
  readonly box: UserBox;
}

/** A box seen along `direction`: `left` to `right` is the way the text runs. */
function along(box: UserBox, direction: Direction): UserBox {
  const { left, bottom, right, top } = box;
  switch (direction) {
    case 0:
      return box;
    case 1:
      return { left: bottom, right: top, bottom: left, top: right };
    case 2:
      return { left: -right, right: -left, bottom, top };
    case 3:
      return { left: -top, right: -bottom, bottom: left, top: right };
  }
}

/** `line` with one more character; the first one gives the direction and the baseline. */
function extend(line: Line | undefined, char: PageChar): Line | undefined {
  const box = union(line?.box, char.box);
  if (!box) return undefined;
  const { direction, baseline } = line ?? char;
  return { box, direction, baseline };
}

/** Whether a character with the box `box` sits on another line than `line`. */
function otherLine(line: Line, char: PageChar, box: UserBox): boolean {
  if (char.direction !== line.direction) return true;
  if (Math.abs(char.baseline - line.baseline) <= SAME_BASELINE) return false;
  const run = along(line.box, line.direction);
  const { bottom, top } = along(box, line.direction);
  const middle = (bottom + top) / 2;
  return middle < run.bottom || middle > run.top;
}

/** The space between the end of `line` and a character with the box `box`, along the line. */
function gapAfter(line: Line, box: UserBox): number {
  return along(box, line.direction).left - along(line.box, line.direction).right;
}

/**
 * Runs of text: characters on one line, in one font size, without a wide gap. 1-based `page`.
 *
 * @internal
 */
export function pageRuns(doc: PdfiumDocument, index: number, page: number): TextRun[] {
  const { chars, toPublic } = readChars(doc, index);
  const runs: TextRun[] = [];
  let text = '';
  let line: Line | undefined;
  let size = 0;
  const end = (): void => {
    const trimmed = text.trim();
    if (trimmed !== '' && line) {
      runs.push({ page, text: trimmed, area: toRect(line.box, toPublic), fontSize: round(size) });
    }
    text = '';
    line = undefined;
  };
  for (const char of chars) {
    if (char.lineBreak) {
      end();
      continue;
    }
    // Leading spaces are not in the run's text: keep them out of its box too.
    if (text === '' && char.text.trim() === '') continue;
    if (char.box && line) {
      const resized = Math.abs(char.size - size) > 0.5;
      const gap = gapAfter(line, char.box);
      if (resized || otherLine(line, char, char.box) || gap > char.size * 1.5) end();
    }
    if (char.box && !line) size = char.size;
    text += char.text;
    line = extend(line, char);
  }
  end();
  return runs;
}

/**
 * Matches of `query` on a page: a string matches case-insensitively, with any run of white space
 * matching any other (line breaks included); a RegExp is used as given. One area per line.
 *
 * @internal
 */
export function searchPage(
  doc: PdfiumDocument,
  index: number,
  page: number,
  query: string | RegExp,
): SearchHit[] {
  const matcher = queryMatcher(query);
  return findOnPage(doc, index, (text) => matcher.find(text)).map(({ text, areas }) => ({
    page,
    text,
    areas,
  }));
}

/** The page text, with each character's index in `chars`. */
function charText(chars: readonly PageChar[]): { text: string; owner: number[] } {
  let text = '';
  const owner: number[] = [];
  for (const [i, char] of chars.entries()) {
    const value = char.lineBreak ? '\n' : char.text;
    text += value;
    for (let k = 0; k < value.length; k++) owner.push(i);
  }
  return { text, owner };
}

/** Each span, as one user-space box per line it spans. */
function spanLines<T extends Span>(
  chars: readonly PageChar[],
  owner: readonly number[],
  spans: readonly T[],
): (T & { lines: UserBox[] })[] {
  const out: (T & { lines: UserBox[] })[] = [];
  for (const span of spans) {
    const first = owner[span.index] ?? 0;
    const last = owner[span.index + span.text.length - 1] ?? first;
    const lines: UserBox[] = [];
    let line: Line | undefined;
    for (let i = first; i <= last; i++) {
      const char = chars[i];
      if (!char) continue;
      if (char.lineBreak || (char.box && line && otherLine(line, char, char.box))) {
        if (line) lines.push(line.box);
        line = undefined;
      }
      line = extend(line, char);
    }
    if (line) lines.push(line.box);
    out.push({ ...span, lines });
  }
  return out;
}

/**
 * User-space boxes (y up) around everything the matchers find on a page, one per line a span
 * covers.
 *
 * @internal
 */
export function matchBoxes(
  doc: PdfiumDocument,
  index: number,
  matchers: readonly TextMatcher[],
): UserBox[] {
  if (matchers.length === 0) return [];
  const { chars } = readChars(doc, index);
  const { text, owner } = charText(chars);
  return spanLines(chars, owner, findAll(text, matchers)).flatMap((span) => span.lines);
}

/**
 * What `find` returns for a page's text, each span with its boxes in the public frame (one per
 * line). 0-based `index`.
 *
 * @internal
 */
export function findOnPage<T extends Span>(
  doc: PdfiumDocument,
  index: number,
  find: (text: string) => T[],
): (T & { areas: Rect[] })[] {
  const { chars, toPublic } = readChars(doc, index);
  const { text, owner } = charText(chars);
  return spanLines(chars, owner, find(text)).map(({ lines, ...span }) => ({
    ...(span as unknown as T),
    areas: lines.map((line) => toRect(line, toPublic)),
  }));
}
