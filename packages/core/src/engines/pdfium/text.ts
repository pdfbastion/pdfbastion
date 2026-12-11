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

/** One character of a page, as PDFium reads it. */
interface PageChar {
  readonly text: string;
  /**
   * Box in the page's user space, where text lines run along x whatever the page rotation;
   * `undefined` for characters PDFium generates (spaces, line breaks).
   */
  readonly box: UserBox | undefined;
  readonly size: number;
  /** A line break, written or generated. */
  readonly lineBreak: boolean;
}

/** Device coordinates are integers: map at this many units per point, then divide. */
const PRECISION = 100;

function withTextPage<T>(
  doc: PdfiumDocument,
  index: number,
  read: (m: WrappedPdfiumModule, page: number, textPage: number) => T,
): T {
  const m = loaded();
  const page = m.FPDF_LoadPage(live(doc), index);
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
      return read(m, page, textPage);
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
        let box: UserBox | undefined;
        if (
          !lineBreak &&
          !m.FPDFText_IsGenerated(textPage, i) &&
          m.FPDFText_GetCharBox(textPage, i, memory, memory + 8, memory + 16, memory + 24)
        ) {
          const [left, right, bottom, top] = [0, 8, 16, 24].map((offset) =>
            m.pdfium.getValue(memory + offset, 'double'),
          ) as [number, number, number, number];
          if (right > left || top > bottom) box = { left, bottom, right, top };
        }
        chars.push({ text, box, size: m.FPDFText_GetFontSize(textPage, i), lineBreak });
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

/** Whether a character box sits on another line than a run's box (user space, y up). */
function otherLine(run: UserBox, box: UserBox): boolean {
  const middle = (box.bottom + box.top) / 2;
  return middle < run.bottom || middle > run.top;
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
  let box: UserBox | undefined;
  let size = 0;
  const end = (): void => {
    const trimmed = text.trim();
    if (trimmed !== '' && box) {
      runs.push({ page, text: trimmed, box: toRect(box, toPublic), fontSize: round(size) });
    }
    text = '';
    box = undefined;
  };
  for (const char of chars) {
    if (char.lineBreak) {
      end();
      continue;
    }
    if (char.box && box) {
      const gap = char.box.left - box.right;
      if (Math.abs(char.size - size) > 0.5 || otherLine(box, char.box) || gap > char.size * 1.5) {
        end();
      }
    }
    if (char.box && !box) size = char.size;
    text += char.text;
    box = union(box, char.box);
  }
  end();
  return runs;
}

/**
 * Matches of `query` on a page: a string matches case-insensitively, with any run of white space
 * matching any other (line breaks included); a RegExp is used as given. One box per line.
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
  return findOnPage(doc, index, (text) => matcher.find(text)).map(({ text, boxes }) => ({
    page,
    text,
    boxes,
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
    let line: UserBox | undefined;
    for (let i = first; i <= last; i++) {
      const char = chars[i];
      if (!char) continue;
      if (char.lineBreak || (char.box && line && otherLine(line, char.box))) {
        if (line) lines.push(line);
        line = undefined;
      }
      line = union(line, char.box);
    }
    if (line) lines.push(line);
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
): (T & { boxes: Rect[] })[] {
  const { chars, toPublic } = readChars(doc, index);
  const { text, owner } = charText(chars);
  return spanLines(chars, owner, find(text)).map(({ lines, ...span }) => ({
    ...(span as unknown as T),
    boxes: lines.map((line) => toRect(line, toPublic)),
  }));
}
