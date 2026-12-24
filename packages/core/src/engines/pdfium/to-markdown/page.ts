/**
 * What a page holds, for `toMarkdown()`: its text in pieces of one style, with their places, and
 * the lines drawn on it, which make tables. Places are in points from the top left corner, with the
 * page turned so that most of its text reads from left to right.
 */
import type { WrappedPdfiumModule } from '@embedpdf/pdfium';

import type { PdfiumDocument } from '../adapter.ts';
import { charBox, charLine, publicMapping, type ToPublic, withTextPage } from '../text.ts';
import { readTags, type Tag } from './tags.ts';

/** How a text looks. */
export interface Style {
  readonly bold: boolean;
  readonly italic: boolean;
  readonly mono: boolean;
  readonly link: string | undefined;
}

/** Text of one style, on one line. */
export interface Piece extends Style {
  text: string;
  /** A space comes before. */
  readonly space: boolean;
  readonly x0: number;
  x1: number;
  readonly baseline: number;
  readonly size: number;
  /** Raised or lowered next to larger text. */
  readonly shift: 'sup' | 'sub' | undefined;
  /** Number of its marked content, `-1` without: links the text to the tags. */
  readonly mark: number;
  /** Marked as no part of the text: a page header, a page number. */
  readonly artifact: boolean;
}

/** Pieces that follow each other on one line, without a wide gap. */
export interface Segment {
  readonly pieces: Piece[];
  x0: number;
  x1: number;
  readonly baseline: number;
  /** Font size of its first text. */
  readonly size: number;
  /** Its place in the order of the file. */
  readonly order: number;
}

/** A straight line, level or upright: `from` and `to` along it, `at` across. */
export interface Rule {
  readonly at: number;
  readonly from: number;
  readonly to: number;
}

/** @internal */
export interface PageContent {
  readonly width: number;
  readonly height: number;
  readonly segments: readonly Segment[];
  readonly level: readonly Rule[];
  readonly upright: readonly Rule[];
  /** Text that runs in other directions, line by line. */
  readonly turned: readonly (readonly Segment[])[];
  readonly tags: readonly Tag[];
}

type Point = readonly [number, number];

/** Quarter turns: which way text runs on the page as displayed. 0: right, 1: up, 2: left, 3: down. */
type Turn = 0 | 1 | 2 | 3;

/** A gap wider than this share of the font size ends a segment. */
const WIDE_GAP = 1.2;
/** Baselines closer than this share of the font size are on one line, for raised or small text. */
const SAME_LINE = 0.55;
/** A drawn line is at most this thick, in points, and at least this long. */
const THICK = 2.5;
const LONG = 6;
/** Pages with more drawings than this are maps or plans: their lines are not read. */
const MAX_PATHS = 20_000;
const MAX_SEGMENTS = 2_000;
const MAX_DEPTH = 5;
const MAX_CROSSINGS = 1_000_000;

const FIXED_PITCH = 1;
const ITALIC = 1 << 6;
const FORCE_BOLD = 1 << 18;

const RTL = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/;

const PATH = 2;
const FORM = 5;

interface Look {
  readonly bold: boolean;
  readonly italic: boolean;
  readonly mono: boolean;
  readonly mark: number;
  readonly artifact: boolean;
}

const PLAIN: Look = { bold: false, italic: false, mono: false, mark: -1, artifact: false };

/** One character, on the page as displayed. */
interface Glyph extends Look {
  readonly text: string;
  readonly space: boolean;
  readonly from: Point;
  readonly to: Point;
  readonly size: number;
  readonly turn: Turn;
  readonly link: string | undefined;
  /** Neither level nor upright: a watermark, most often. */
  readonly slanted: boolean;
}

/** Reads a text that PDFium writes in UTF-16, given how it asks for it. @internal */
export function utf16(
  m: WrappedPdfiumModule,
  read: (buffer: number, length: number) => number,
): string {
  const bytes = read(0, 0);
  if (bytes <= 2) return '';
  const buffer = m.pdfium.wasmExports.malloc(bytes);
  try {
    read(buffer, bytes);
    return m.pdfium.UTF16ToString(buffer);
  } finally {
    m.pdfium.wasmExports.free(buffer);
  }
}

function utf8(m: WrappedPdfiumModule, read: (buffer: number, length: number) => number): string {
  const bytes = read(0, 0);
  if (bytes <= 1) return '';
  const buffer = m.pdfium.wasmExports.malloc(bytes);
  try {
    read(buffer, bytes);
    return m.pdfium.UTF8ToString(buffer);
  } finally {
    m.pdfium.wasmExports.free(buffer);
  }
}

function isArtifact(m: WrappedPdfiumModule, object: number, memory: number): boolean {
  for (let i = m.FPDFPageObj_CountMarks(object) - 1; i >= 0; i -= 1) {
    const mark = m.FPDFPageObj_GetMark(object, i);
    // "Artifact" and its end, in UTF-16: 18 bytes.
    if (!m.FPDFPageObjMark_GetName(mark, memory, 32, memory + 32)) continue;
    if (m.pdfium.getValue(memory + 32, 'i32') !== 18) continue;
    if (m.pdfium.UTF16ToString(memory) === 'Artifact') return true;
  }
  return false;
}

function lookOf(m: WrappedPdfiumModule, object: number, memory: number): Look {
  const font = m.FPDFTextObj_GetFont(object);
  const name = font ? utf8(m, (at, length) => m.FPDFFont_GetBaseFontName(font, at, length)) : '';
  const flags = font ? Math.max(0, m.FPDFFont_GetFlags(font)) : 0;
  return {
    bold:
      /bold|black|heavy|demi|[-,]bd|(?:cm|sf|lm|ec)b[xs]/i.test(name) || (flags & FORCE_BOLD) !== 0,
    italic:
      /italic|oblique|slanted|[-,]it\b|(?:cm|sf|lm)b?x?ti/i.test(name) || (flags & ITALIC) !== 0,
    mono:
      /courier|mono|consol|menlo|typewriter|(?:cm|sf|ec)tt/i.test(name) ||
      (flags & FIXED_PITCH) !== 0,
    mark: m.FPDFPageObj_GetMarkedContentID(object),
    artifact: isArtifact(m, object, memory),
  };
}

interface Link {
  readonly left: number;
  readonly right: number;
  readonly bottom: number;
  readonly top: number;
  readonly url: string;
}

const URI_ACTION = 3;

/** Links to addresses, in the page's own space. */
function readLinks(m: WrappedPdfiumModule, doc: number, page: number, memory: number): Link[] {
  const links: Link[] = [];
  m.pdfium.setValue(memory, 0, 'i32');
  while (m.FPDFLink_Enumerate(page, memory, memory + 4)) {
    const link = m.pdfium.getValue(memory + 4, 'i32');
    const action = m.FPDFLink_GetAction(link);
    if (!action || m.FPDFAction_GetType(action) !== URI_ACTION) continue;
    const url = utf8(m, (at, length) => m.FPDFAction_GetURIPath(doc, action, at, length)).trim();
    if (!/^(?:https?|mailto|tel|ftp):/i.test(url)) continue;
    if (!m.FPDFLink_GetAnnotRect(link, memory + 8)) continue;
    const [left = 0, top = 0, right = 0, bottom = 0] = [8, 12, 16, 20].map((offset) =>
      m.pdfium.getValue(memory + offset, 'float'),
    );
    links.push({ left, right, bottom, top, url });
  }
  return links;
}

function readGlyphs(
  m: WrappedPdfiumModule,
  textPage: number,
  links: readonly Link[],
  toPublic: ToPublic,
  memory: number,
): Glyph[] {
  const glyphs: Glyph[] = [];
  const looks = new Map<number, Look>();
  const count = m.FPDFText_CountChars(textPage);
  let space = false;
  let slanted = 0;
  let angleOf = -1;
  for (let i = 0; i < count; i += 1) {
    const code = m.FPDFText_GetUnicode(textPage, i);
    // PDFium writes 2 for a hyphen that cuts a word at the end of a line.
    const text =
      code === 2 ? '\u00ad' : code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    if (text === '' || text.trim() === '' || /[\p{Cc}\ufffe\uffff]/u.test(text)) {
      space = true;
      continue;
    }
    const box = charBox(m, textPage, i, memory);
    const line = charLine(m, textPage, i, memory);
    const { direction, size } = line;
    const last = glyphs.at(-1);
    if (!box) {
      // A letter of a ligature: its first one has the box.
      if (last) glyphs[glyphs.length - 1] = { ...last, text: last.text + text };
      continue;
    }
    const level = direction % 2 === 0;
    const baseline = Number.isFinite(line.baseline) ? line.baseline : level ? box.bottom : box.left;
    const ends: readonly [Point, Point] = level
      ? [toPublic(box.left, baseline), toPublic(box.right, baseline)]
      : [toPublic(baseline, box.bottom), toPublic(baseline, box.top)];
    const [from, to] = direction === 0 || direction === 1 ? ends : [ends[1], ends[0]];
    const object = m.FPDFText_GetTextObject(textPage, i);
    let look = looks.get(object);
    if (!look) {
      look = object ? lookOf(m, object, memory) : PLAIN;
      looks.set(object, look);
    }
    if (object !== angleOf) {
      angleOf = object;
      slanted = m.FPDFText_GetCharAngle(textPage, i);
    }
    const x = (box.left + box.right) / 2;
    const y = (box.bottom + box.top) / 2;
    const link = links.find((l) => x >= l.left && x <= l.right && y >= l.bottom && y <= l.top);
    const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
    const turn: Turn = Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? 0 : 2) : dy < 0 ? 1 : 3;
    glyphs.push({
      ...look,
      text,
      space,
      from,
      to,
      size,
      turn,
      link: link?.url,
      slanted: isSlanted(slanted),
    });
    space = false;
  }
  return glyphs;
}

/** Whether an angle, in radians, is not a quarter turn. */
function isSlanted(angle: number): boolean {
  const quarter = Math.PI / 2;
  return Math.abs(angle / quarter - Math.round(angle / quarter)) * quarter > 0.05;
}

/** Slanted text, as one line. */
function slantedLine(glyphs: readonly Glyph[]): Segment[] {
  const [first] = glyphs;
  if (!first) return [];
  const text = glyphs.map((glyph, i) => (glyph.space && i > 0 ? ' ' : '') + glyph.text).join('');
  const { bold, italic, mono, link, mark, artifact, size } = first;
  const place = { x0: 0, x1: text.length * size * 0.5, baseline: size, size };
  const style = { bold, italic, mono, link, mark, artifact, shift: undefined };
  return [{ ...place, order: 0, pieces: [{ ...place, ...style, text, space: true }] }];
}

/** The place of a point once the page is turned, so that text running `turn` reads normally. */
function turner(turn: Turn, width: number, height: number): (point: Point) => Point {
  switch (turn) {
    case 0:
      return (point) => point;
    case 1:
      return ([x, y]) => [height - y, x];
    case 2:
      return ([x, y]) => [width - x, height - y];
    case 3:
      return ([x, y]) => [y, width - x];
  }
}

function sameStyle(a: Piece, b: Omit<Piece, 'text' | 'space'>): boolean {
  return (
    a.bold === b.bold &&
    a.italic === b.italic &&
    a.mono === b.mono &&
    a.link === b.link &&
    a.shift === b.shift &&
    a.mark === b.mark &&
    a.artifact === b.artifact
  );
}

/** Glyphs, in the order of the file, put together in lines. */
function toSegments(
  glyphs: readonly Glyph[],
  place: (point: Point) => Point,
  upright: readonly Rule[],
): Segment[] {
  const segments: Segment[] = [];
  let segment: Segment | undefined;
  let previous: { x0: number; x1: number } | undefined;
  for (const glyph of glyphs) {
    const [a, y] = place(glyph.from);
    const [b] = place(glyph.to);
    const [x0, x1] = [Math.min(a, b), Math.max(a, b)];
    const wide = false;
    if (segment && previous) {
      const size = Math.max(segment.size, glyph.size);
      const rise = segment.baseline - y;
      const gap = Math.max(x0 - segment.x1, segment.x0 - x1);
      const back = x0 < previous.x0 - size && !RTL.test(glyph.text) && !RTL.test(lastText(segment));
      const resized = glyph.size / segment.size;
      const shifted = Math.abs(rise) > 0.12 * size;
      const [left, right] = [Math.min(previous.x1, x1), Math.max(previous.x0, x0)];
      const ends =
        gap > WIDE_GAP * size ||
        back ||
        Math.abs(rise) > SAME_LINE * size ||
        (shifted && resized > 0.9 && lastPiece(segment)?.shift === undefined) ||
        upright.some(
          ({ at, from, to }) => at >= left - 0.5 && at <= right + 0.5 && from < y && to > y - 1,
        );
      if (ends) segment = undefined;
    }
    // Parts that run in opposite directions may touch each other, without a space.
    const apart = glyph.space || !segments.length || wide;
    const inside: Segment | undefined = segment;
    const rise = inside ? inside.baseline - y : 0;
    const small = inside !== undefined && glyph.size < 0.9 * inside.size;
    const shift: Piece['shift'] =
      small && rise > 0.15 * inside.size
        ? 'sup'
        : small && rise < -0.05 * inside.size
          ? 'sub'
          : undefined;
    const { text, space, bold, italic, mono, link, mark, artifact, size } = glyph;
    const piece = { x0, x1, baseline: y, size, shift, bold, italic, mono, link, mark, artifact };
    if (!inside) {
      const started = {
        pieces: [{ ...piece, text, space: apart }],
        x0,
        x1,
        baseline: y,
        size,
        order: segments.length,
      };
      segments.push(started);
      segment = started;
    } else {
      const last = inside.pieces.at(-1);
      if (last && sameStyle(last, piece)) {
        last.text += (space ? ' ' : '') + text;
        last.x1 = Math.max(last.x1, x1);
      } else inside.pieces.push({ ...piece, text, space });
      inside.x0 = Math.min(inside.x0, x0);
      inside.x1 = Math.max(inside.x1, x1);
    }
    previous = { x0, x1 };
  }
  return segments;
}

const lastPiece = (segment: Segment): Piece | undefined => segment.pieces.at(-1);
const lastText = (segment: Segment): string => lastPiece(segment)?.text.slice(-1) ?? '';

type Matrix = readonly [number, number, number, number, number, number];
const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

function multiply(m: Matrix, n: Matrix): Matrix {
  return [
    m[0] * n[0] + m[1] * n[2],
    m[0] * n[1] + m[1] * n[3],
    m[2] * n[0] + m[3] * n[2],
    m[2] * n[1] + m[3] * n[3],
    m[4] * n[0] + m[5] * n[2] + n[4],
    m[4] * n[1] + m[5] * n[3] + n[5],
  ];
}

function matrixOf(m: WrappedPdfiumModule, object: number, memory: number): Matrix {
  if (!m.FPDFPageObj_GetMatrix(object, memory)) return IDENTITY;
  return [0, 4, 8, 12, 16, 20].map((offset) =>
    m.pdfium.getValue(memory + offset, 'float'),
  ) as unknown as Matrix;
}

/** Whether a path is filled, and drawn along its edges, with something else than white. */
function painted(
  m: WrappedPdfiumModule,
  object: number,
  memory: number,
): { fill: boolean; stroke: boolean } {
  if (!m.FPDFPath_GetDrawMode(object, memory, memory + 4)) return { fill: false, stroke: false };
  const filled = m.pdfium.getValue(memory, 'i32') !== 0;
  const stroke = m.pdfium.getValue(memory + 4, 'i32') !== 0;
  const color = (read: (r: number, g: number, b: number, a: number) => boolean): boolean => {
    if (!read(memory, memory + 4, memory + 8, memory + 12)) return true;
    const [r = 0, g = 0, b = 0, a = 255] = [0, 4, 8, 12].map((offset) =>
      m.pdfium.getValue(memory + offset, 'i32'),
    );
    return a > 0 && Math.min(r, g, b) < 252;
  };
  return {
    fill: filled && color((r, g, b, a) => m.FPDFPageObj_GetFillColor(object, r, g, b, a)),
    stroke: stroke && color((r, g, b, a) => m.FPDFPageObj_GetStrokeColor(object, r, g, b, a)),
  };
}

/** The level and upright lines of a page, in the page's own space: pairs of points. */
function readRules(
  m: WrappedPdfiumModule,
  page: number,
  memory: number,
): (readonly [Point, Point])[] {
  const rules: (readonly [Point, Point])[] = [];
  let paths = 0;
  const readPath = (object: number, matrix: Matrix): void => {
    const count = m.FPDFPath_CountSegments(object);
    if (count < 2 || count > MAX_SEGMENTS) return;
    const { fill, stroke } = painted(m, object, memory);
    if (!fill && !stroke) return;
    const [a, b, c, d, e, f] = multiply(matrixOf(m, object, memory), matrix);
    let shape: Point[] = [];
    const end = (): void => {
      const xs = shape.map(([x]) => x);
      const ys = shape.map(([, y]) => y);
      const [left, right] = [Math.min(...xs), Math.max(...xs)];
      const [bottom, top] = [Math.min(...ys), Math.max(...ys)];
      if (shape.length >= 4 && right - left <= THICK && top - bottom > LONG) {
        const x = (left + right) / 2;
        rules.push([[x, bottom], [x, top]]); // prettier-ignore
      } else if (shape.length >= 4 && top - bottom <= THICK && right - left > LONG) {
        const y = (bottom + top) / 2;
        rules.push([[left, y], [right, y]]); // prettier-ignore
      } else if (stroke || shape.length <= 5) {
        shape.slice(1).forEach((point, i) => {
          rules.push([shape[i] ?? point, point]);
        });
      }
      shape = [];
    };
    for (let i = 0; i < count; i += 1) {
      const segment = m.FPDFPath_GetPathSegment(object, i);
      const type = m.FPDFPathSegment_GetType(segment);
      if (!m.FPDFPathSegment_GetPoint(segment, memory, memory + 4)) return;
      const x = m.pdfium.getValue(memory, 'float');
      const y = m.pdfium.getValue(memory + 4, 'float');
      const point: Point = [a * x + c * y + e, b * x + d * y + f];
      if (type === 2 && shape.length > 0) end(); // 0: line, 1: curve, 2: move
      if (type === 1) return; // a curved drawing
      shape.push(point);
      const [first] = shape;
      if (m.FPDFPathSegment_GetClose(segment) && first) {
        shape.push(first);
        end();
      }
    }
    if (shape.length > 1) end();
  };
  const visit = (object: number, matrix: Matrix, depth: number): void => {
    const type = m.FPDFPageObj_GetType(object);
    if (type === PATH) {
      paths += 1;
      if (paths <= MAX_PATHS) readPath(object, matrix);
    } else if (type === FORM && depth < MAX_DEPTH) {
      const inner = multiply(matrixOf(m, object, memory), matrix);
      const count = m.FPDFFormObj_CountObjects(object);
      for (let i = 0; i < count; i += 1)
        visit(m.FPDFFormObj_GetObject(object, i), inner, depth + 1);
    }
  };
  const count = m.FPDFPage_CountObjects(page);
  for (let i = 0; i < count; i += 1) visit(m.FPDFPage_GetObject(page, i), IDENTITY, 0);
  return paths > MAX_PATHS ? [] : rules;
}

/** @internal */
export function readPage(doc: PdfiumDocument, index: number): PageContent {
  return withTextPage(doc, index, (m, page, textPage, pointer) => {
    const memory = m.pdfium.wasmExports.malloc(64);
    try {
      const toPublic = publicMapping(m, page, memory);
      const width = m.FPDF_GetPageWidthF(page);
      const height = m.FPDF_GetPageHeightF(page);
      const links = readLinks(m, pointer, page, memory);
      const all = readGlyphs(m, textPage, links, toPublic, memory);
      const glyphs = all.filter(({ slanted }) => !slanted);
      const slanted = slantedLine(all.filter((glyph) => glyph.slanted));
      const turns = ([0, 1, 2, 3] as const)
        .map((turn) => ({ turn, glyphs: glyphs.filter((glyph) => glyph.turn === turn) }))
        .sort((a, b) => b.glyphs.length - a.glyphs.length);
      const main = turns[0]?.turn ?? 0;
      const place = turner(main, width, height);

      const level: Rule[] = [];
      const upright: Rule[] = [];
      for (const ends of readRules(m, page, memory)) {
        const [[x0, y0], [x1, y1]] = ends.map(([x, y]) => place(toPublic(x, y))) as [Point, Point];
        if (Math.abs(y1 - y0) < 0.5 && Math.abs(x1 - x0) > LONG) {
          level.push({ at: (y0 + y1) / 2, from: Math.min(x0, x1), to: Math.max(x0, x1) });
        } else if (Math.abs(x1 - x0) < 0.5 && Math.abs(y1 - y0) > LONG) {
          upright.push({ at: (x0 + x1) / 2, from: Math.min(y0, y1), to: Math.max(y0, y1) });
        }
      }
      // A plan or a map, not tables.
      if (level.length * upright.length > MAX_CROSSINGS) {
        level.length = 0;
        upright.length = 0;
      }
      const sideways = main % 2 === 1;
      return {
        width: sideways ? height : width,
        height: sideways ? width : height,
        segments: toSegments(turns[0]?.glyphs ?? [], place, upright),
        level,
        upright,
        turned: [
          ...turns
            .slice(1)
            .filter((other) => other.glyphs.length > 0)
            .map((other) => toSegments(other.glyphs, turner(other.turn, width, height), [])),
          ...(slanted.length > 0 ? [slanted] : []),
        ],
        tags: readTags(m, page),
      };
    } finally {
      m.pdfium.wasmExports.free(memory);
    }
  });
}
