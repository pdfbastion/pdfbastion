/**
 * Lays blocks out on pages, from top to bottom. Coordinates are those of the library: points from
 * the top-left corner of the page.
 */
import {
  beginText,
  endText,
  fill,
  lineTo,
  moveText,
  moveTo,
  type PDFDocument,
  type PDFFont,
  type PDFPage,
  rectangle,
  setFillingRgbColor,
  setFontAndSize,
  setLineWidth,
  setStrokingRgbColor,
  showText,
  stroke,
} from '@cantoo/pdf-lib';

import { PdfBastionError } from '../../../errors.ts';
import { annotsOf } from '../annotations.ts';
import { containSize, drawImageBox, type LoadedFont, PageCanvas } from '../draw.ts';
import type { EmbeddedImage } from '../images.ts';
import { name } from '../objects.ts';
import { webAction } from '../structure.ts';
import type { Align, Block, ListItem, Run } from './blocks.ts';

type Rgb = readonly [number, number, number];
const INK: Rgb = [0.1, 0.1, 0.12];
const PALE: Rgb = [0.4, 0.4, 0.45];
const LINK: Rgb = [0.04, 0.33, 0.7];
const LINES: Rgb = [0.78, 0.78, 0.83];
const SHADE: Rgb = [0.95, 0.95, 0.965];

/** Sizes of the headings, from the first level to the sixth, as parts of that of the text. */
const HEADINGS = [2, 1.55, 1.28, 1.12, 1, 1];
const LINE_HEIGHT = 1.45;
const CODE_SIZE = 0.88;
/** Below this width, quotes and lists no longer move their content to the right. */
const MIN_WIDTH = 120;
const POINTS_PER_PIXEL = 0.75;

/** @internal */
export interface Fonts {
  readonly regular: LoadedFont;
  readonly bold: LoadedFont;
  readonly italic: LoadedFont;
  readonly boldItalic: LoadedFont;
  readonly code: LoadedFont;
}

/** @internal */
export interface Layout {
  readonly width: number;
  readonly height: number;
  readonly margin: {
    readonly top: number;
    readonly right: number;
    readonly bottom: number;
    readonly left: number;
  };
  readonly fontSize: number;
  readonly fonts: Fonts;
  readonly images: ReadonlyMap<string, EmbeddedImage>;
  /** A text as its font can write it. */
  readonly clean: (text: string, font: LoadedFont) => string;
  /** Called for each page after the first; throws to stop. */
  readonly onPage: (count: number) => void;
}

/** @internal */
export interface Heading {
  readonly title: string;
  readonly level: number;
  readonly page: number;
}

/** A piece of a line, in one font. */
interface Piece {
  text: string;
  width: number;
  readonly run: Run;
  readonly font: LoadedFont;
  readonly size: number;
}
type Line = readonly Piece[];

interface Word {
  readonly kind: 'word' | 'space' | 'break';
  readonly pieces: Piece[];
  width: number;
}

/** Scripts written without spaces: a line may end after any character. */
const WITHOUT_SPACES = /([\u2e80-\u312f\u31a0-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uff00-\uffef])/;

const lineWidth = (line: Line): number => line.reduce((sum, piece) => sum + piece.width, 0);

/** @internal */
export class Writer {
  readonly headings: Heading[] = [];
  readonly #pdf: PDFDocument;
  readonly #layout: Layout;
  readonly #widths = new Map<PDFFont, Map<string, number>>();
  #page!: PDFPage;
  #canvas!: PageCanvas;
  #count = 0;
  /** Where the next line goes. */
  #y = 0;
  /** Bars of the open quotes: where each starts on this page. */
  readonly #bars: { readonly x: number; top: number }[] = [];

  constructor(pdf: PDFDocument, layout: Layout) {
    this.#pdf = pdf;
    this.#layout = layout;
    this.#open();
  }

  // ─── pages ───────────────────────────────────────────────────────────────────────────────

  get #top(): number {
    return this.#layout.margin.top;
  }
  get #bottom(): number {
    return this.#layout.height - this.#layout.margin.bottom;
  }
  get #atTop(): boolean {
    return this.#y <= this.#top + 0.01;
  }

  #open(): void {
    const { width, height } = this.#layout;
    this.#page = this.#pdf.addPage([width, height]);
    this.#canvas = new PageCanvas(this.#pdf, this.#page);
    this.#count += 1;
    this.#y = this.#top;
    for (const bar of this.#bars) bar.top = this.#y;
  }

  #close(): void {
    for (const bar of this.#bars) this.#bar(bar.x, bar.top, this.#y);
    this.#canvas.finish();
  }

  /** Go on with a new page. */
  newPage(): void {
    this.#close();
    this.#layout.onPage(this.#count);
    this.#open();
  }

  /** Make sure that `height` fits under the last line; a page that is empty has to do. */
  #need(height: number): void {
    if (this.#y + height > this.#bottom + 0.01 && !this.#atTop) this.newPage();
  }

  /** Leave a space, which a new page makes useless. */
  #space(height: number): void {
    if (!this.#atTop) this.#y = Math.min(this.#y + height, this.#bottom);
  }

  /** To call once, after the last block. */
  finish(): void {
    this.#close();
  }

  // ─── text ────────────────────────────────────────────────────────────────────────────────

  #font(run: Run): LoadedFont {
    const { fonts } = this.#layout;
    if (run.code) return fonts.code;
    if (run.bold) return run.italic ? fonts.boldItalic : fonts.bold;
    return run.italic ? fonts.italic : fonts.regular;
  }

  /**
   * Width of a text at size 1. The standard fonts are drawn without kerning, which pdf-lib counts
   * in the width of a text: their characters are measured one by one.
   */
  #measure(text: string, { font, standard }: LoadedFont): number {
    let known = this.#widths.get(font);
    if (!known) {
      known = new Map();
      this.#widths.set(font, known);
    }
    const width = (part: string): number => {
      let value = known.get(part);
      if (value === undefined) {
        value = font.widthOfTextAtSize(part, 1000) / 1000;
        // Long texts are rarely seen twice.
        if (part.length < 40) known.set(part, value);
      }
      return value;
    };
    if (!standard) return width(text);
    let sum = 0;
    for (const char of text) sum += width(char);
    return sum;
  }

  #piece(text: string, run: Run, size: number): Piece {
    const font = this.#font(run);
    const own = run.code ? size * CODE_SIZE : size;
    return { text, run, font, size: own, width: this.#measure(text, font) * own };
  }

  #words(runs: readonly Run[], size: number): Word[] {
    const words: Word[] = [];
    let open: Word | undefined;
    for (const run of runs) {
      if (run.lineBreak) {
        open = undefined;
        words.push({ kind: 'break', pieces: [], width: 0 });
        continue;
      }
      const text = this.#layout.clean(run.text, this.#font(run));
      for (const part of text.split(/( +)/)) {
        if (part === '') continue;
        if (part.startsWith(' ')) {
          const piece = this.#piece(part, run, size);
          open = undefined;
          words.push({ kind: 'space', pieces: [piece], width: piece.width });
          continue;
        }
        for (const bit of part.split(WITHOUT_SPACES)) {
          if (bit === '') continue;
          const piece = this.#piece(bit, run, size);
          if (!open || WITHOUT_SPACES.test(bit)) {
            open = { kind: 'word', pieces: [], width: 0 };
            words.push(open);
          }
          open.pieces.push(piece);
          open.width += piece.width;
          if (WITHOUT_SPACES.test(bit)) open = undefined;
        }
      }
    }
    return words;
  }

  /** Cut a word that is longer than a line. */
  #cut(word: Word, size: number, room: number, first: number): Line[] {
    const lines: Piece[][] = [[]];
    let left = first;
    for (const { text, run } of word.pieces) {
      for (const char of text) {
        const piece = this.#piece(char, run, size);
        if (piece.width > left && (lines.at(-1)?.length ?? 0) > 0) {
          lines.push([]);
          left = room;
        }
        const line = lines.at(-1) ?? [];
        const last = line.at(-1);
        if (last?.run === run) {
          last.text += char;
          last.width += piece.width;
        } else {
          line.push(piece);
        }
        left -= piece.width;
      }
    }
    return lines;
  }

  /** Cut runs into lines. `indented` keeps the spaces at the start of the text. */
  #wrap(runs: readonly Run[], size: number, room: number, indented = false): Line[] {
    const lines: Piece[][] = [[]];
    let used = 0;
    let fresh = indented;
    for (const word of this.#words(runs, size)) {
      const line = lines.at(-1) ?? [];
      if (word.kind === 'break') {
        lines.push([]);
        used = 0;
      } else if (word.kind === 'space') {
        // The spaces where a line ends are not drawn.
        if ((used > 0 || fresh) && used + word.width <= room) {
          line.push(...word.pieces);
          used += word.width;
        }
      } else if (used + word.width <= room + 0.01) {
        line.push(...word.pieces);
        used += word.width;
      } else if (word.width <= room) {
        lines.push([...word.pieces]);
        used = word.width;
      } else {
        // Longer than a line: an address, or a text without spaces.
        const [start = [], ...others] = this.#cut(word, size, room, room);
        if (used > 0) lines.push([...start]);
        else line.push(...start);
        for (const other of others) lines.push([...other]);
        used = lineWidth(lines.at(-1) ?? []);
      }
      fresh = false;
    }
    return lines.map((line) => {
      const end = line.findLastIndex(({ text }) => text.trim() !== '');
      return end < 0 ? [] : line.slice(0, end + 1);
    });
  }

  /** Draw a line whose box starts at `top`. */
  #draw(line: Line, x: number, top: number, size: number, height: number, color: Rgb): void {
    const canvas = this.#canvas;
    const baseline = top + (height - size) / 2 + size * 0.8;
    let at = x;
    for (const piece of line) {
      const { run, font, width } = piece;
      if (run.code) this.#box(at, baseline - size * 0.82, width, size * 1.08, SHADE);
      const ink = run.href ? LINK : color;
      if (piece.text.trim() !== '') {
        canvas.push(
          beginText(),
          setFillingRgbColor(...ink),
          setFontAndSize(canvas.fontName(font.font), piece.size),
          moveText(at, canvas.up(baseline)),
          showText(font.font.encodeText(piece.text)),
          endText(),
        );
      }
      if (run.strike) this.#line(at, baseline - size * 0.27, at + width, ink, size * 0.06);
      if (run.href) this.#link(run.href, at, baseline - size * 0.85, width, size * 1.1);
      at += width;
    }
  }

  #link(url: string, x: number, y: number, width: number, height: number): void {
    const { context } = this.#pdf;
    const link = context.obj({
      Type: 'Annot',
      Subtype: 'Link',
      Rect: [x, this.#canvas.up(y + height), x + width, this.#canvas.up(y)],
      Border: [0, 0, 0],
      F: 4,
      P: this.#page.ref,
    });
    link.set(name('A'), webAction(this.#pdf, url));
    annotsOf(this.#page).push(context.register(link));
  }

  #text(runs: readonly Run[], size: number, x: number, width: number, color: Rgb): void {
    this.#lines(this.#wrap(runs, size, width), size, x, color);
  }

  #lines(lines: readonly Line[], size: number, x: number, color: Rgb): void {
    const height = size * LINE_HEIGHT;
    // No first line alone at the bottom of a page.
    this.#need(height * Math.min(2, lines.length));
    for (const line of lines) {
      this.#need(height);
      this.#draw(line, x, this.#y, size, height, color);
      this.#y += height;
    }
  }

  /** A line of plain text, kept as it is, then wrapped. */
  plainLine(text: string): void {
    const { margin, width, fontSize } = this.#layout;
    const room = width - margin.left - margin.right;
    const height = fontSize * LINE_HEIGHT;
    for (const line of this.#wrap([{ text }], fontSize, room, true)) {
      this.#need(height);
      this.#draw(line, margin.left, this.#y, fontSize, height, INK);
      this.#y += height;
    }
  }

  // ─── shapes ──────────────────────────────────────────────────────────────────────────────

  #box(x: number, y: number, width: number, height: number, color: Rgb): void {
    const canvas = this.#canvas;
    canvas.push(
      setFillingRgbColor(...color),
      rectangle(x, canvas.up(y + height), width, height),
      fill(),
    );
  }

  #frame(x: number, y: number, width: number, height: number): void {
    const canvas = this.#canvas;
    canvas.push(
      setStrokingRgbColor(...LINES),
      setLineWidth(0.6),
      rectangle(x, canvas.up(y + height), width, height),
      stroke(),
    );
  }

  #line(x: number, y: number, end: number, color: Rgb, thickness: number): void {
    const canvas = this.#canvas;
    canvas.push(
      setStrokingRgbColor(...color),
      setLineWidth(thickness),
      moveTo(x, canvas.up(y)),
      lineTo(end, canvas.up(y)),
      stroke(),
    );
  }

  #bar(x: number, top: number, bottom: number): void {
    if (bottom > top) this.#box(x, top, 2.5, bottom - top, LINES);
  }

  // ─── blocks ──────────────────────────────────────────────────────────────────────────────

  /** One block of the text itself, over the whole width. */
  block(block: Block): void {
    const { margin, width } = this.#layout;
    this.#block(block, margin.left, width - margin.left - margin.right, INK, false);
  }

  #blocks(blocks: readonly Block[], x: number, width: number, color: Rgb, tight: boolean): void {
    for (const block of blocks) this.#block(block, x, width, color, tight);
  }

  #block(block: Block, x: number, width: number, color: Rgb, tight: boolean): void {
    const size = this.#layout.fontSize;
    const after = tight ? 0 : size * 0.6;
    switch (block.type) {
      case 'heading': {
        const own = size * (HEADINGS[block.level - 1] ?? 1);
        const runs = block.runs.map((run) => ({ ...run, bold: true }));
        const lines = this.#wrap(runs, own, width);
        this.#space(own * 0.6);
        // A heading stays with the text that follows it.
        this.#need(lines.length * own * LINE_HEIGHT + size * LINE_HEIGHT * 2);
        const title = block.runs.map(({ text, lineBreak }) => (lineBreak ? ' ' : text)).join('');
        this.headings.push({ title: title.trim(), level: block.level, page: this.#count });
        this.#lines(lines, own, x, color);
        this.#space(size * 0.25);
        break;
      }
      case 'paragraph':
        this.#text(block.runs, size, x, width, color);
        this.#space(after);
        break;
      case 'code':
        this.#code(block.text, x, width);
        this.#space(size * 0.7);
        break;
      case 'quote': {
        const indent = width - 14 >= MIN_WIDTH ? 14 : 0;
        this.#need(size * LINE_HEIGHT);
        this.#bars.push({ x, top: this.#y });
        this.#blocks(block.blocks, x + indent, width - indent, PALE, false);
        const bar = this.#bars.pop();
        // The space under the last block is not part of the quote.
        if (bar) this.#bar(bar.x, bar.top, this.#atTop ? this.#y : this.#y - after);
        break;
      }
      case 'list':
        this.#list(block.items, block.start, block.tight, x, width, color);
        this.#space(after);
        break;
      case 'table':
        this.#table(block.rows, block.align, x, width, color);
        this.#space(size * 0.8);
        break;
      case 'image':
        this.#image(block, x, width);
        this.#space(after);
        break;
      case 'rule':
        this.#need(size * 1.5);
        this.#line(x, this.#y + size * 0.5, x + width, LINES, 0.8);
        this.#y += size * 1.5;
        break;
    }
  }

  #code(text: string, x: number, width: number): void {
    const size = this.#layout.fontSize * CODE_SIZE;
    const height = size * 1.4;
    const inside = Math.min(8, width / 8);
    const { code } = this.#layout.fonts;
    const room = width - 2 * inside;
    const run: Run = { text: '' };
    const lines = text.split('\n').flatMap((line): string[] => {
      const clean = this.#layout.clean(line, code);
      const out = [''];
      let used = 0;
      for (const char of clean) {
        const own = this.#measure(char, code) * size;
        if (used + own > room && used > 0) {
          out.push('');
          used = 0;
        }
        out[out.length - 1] += char;
        used += own;
      }
      return out;
    });
    this.#space(2);
    this.#need(2 * inside + height * Math.min(2, lines.length));
    const shade = (tall: number): void => {
      // A little more, so that no white line shows between two boxes.
      this.#box(x, this.#y, width, tall + 0.3, SHADE);
    };
    shade(inside);
    this.#y += inside;
    for (const line of lines) {
      this.#need(height);
      shade(height);
      const piece: Piece = { text: line, run, font: code, size, width: 0 };
      this.#draw([piece], x + inside, this.#y, size, height, INK);
      this.#y += height;
    }
    shade(Math.max(0, Math.min(inside, this.#bottom - this.#y)));
    this.#y += inside;
  }

  #list(
    items: readonly ListItem[],
    start: number | undefined,
    tight: boolean,
    left: number,
    room: number,
    color: Rgb,
  ): void {
    const size = this.#layout.fontSize;
    const height = size * LINE_HEIGHT;
    const marks = items.map((item, i) =>
      item.done !== undefined ? '' : start === undefined ? '•' : `${start + i}.`,
    );
    const { regular } = this.#layout.fonts;
    const widest = Math.max(
      ...marks.map((mark) => this.#measure(this.#layout.clean(mark, regular), regular) * size),
    );
    const wanted = Math.max(size * 1.4, widest + size * 0.5);
    // Too deep to go on moving to the right: stay where the text still has room.
    const x = Math.max(this.#layout.margin.left, Math.min(left, left + room - wanted - MIN_WIDTH));
    const width = left + room - x;
    const indent = Math.min(wanted, width / 2);
    for (const [i, item] of items.entries()) {
      this.#need(height);
      const page = this.#count;
      const top = this.#y;
      if (item.done !== undefined) {
        this.#task(item.done, x, top, size, height);
      } else {
        const mark = this.#wrap([{ text: marks[i] ?? '' }], size, Infinity)[0] ?? [];
        // Numbers end at the same place.
        this.#draw(mark, x + indent - size * 0.5 - lineWidth(mark), top, size, height, color);
      }
      this.#blocks(item.blocks, x + indent, width - indent, color, tight);
      if (this.#count === page && this.#y < top + height) this.#y = top + height;
    }
  }

  #task(done: boolean, x: number, top: number, size: number, height: number): void {
    const side = size * 0.75;
    const y = top + (height - side) / 2;
    this.#frame(x + size * 0.1, y, side, side);
    if (!done) return;
    const canvas = this.#canvas;
    const left = x + size * 0.1;
    canvas.push(
      setStrokingRgbColor(...INK),
      setLineWidth(size * 0.1),
      moveTo(left + side * 0.2, canvas.up(y + side * 0.55)),
      lineTo(left + side * 0.42, canvas.up(y + side * 0.78)),
      lineTo(left + side * 0.82, canvas.up(y + side * 0.25)),
      stroke(),
    );
  }

  #image(block: Extract<Block, { type: 'image' }>, x: number, width: number): void {
    const image = this.#layout.images.get(block.address);
    if (!image) {
      const { fontSize } = this.#layout;
      const text = block.text.trim() === '' ? block.address : block.text;
      this.#text([{ text: `[${text}]`, italic: true }], fontSize, x, width, PALE);
      return;
    }
    // At its own size, unless it is larger than the page.
    const size = containSize(
      image.width,
      image.height,
      Math.min(width, image.width * POINTS_PER_PIXEL),
      Math.min(this.#bottom - this.#top, image.height * POINTS_PER_PIXEL),
    );
    this.#need(size.height);
    drawImageBox(this.#canvas, image, { x, y: this.#y, ...size });
    this.#y += size.height;
  }

  // ─── tables ──────────────────────────────────────────────────────────────────────────────

  #columns(rows: readonly (readonly (readonly Run[])[])[], size: number, width: number): number[] {
    const count = rows[0]?.length ?? 0;
    const inside = this.#inside(width, count);
    /** Widths without any wrapping, and with a break at each space. */
    const wanted = new Array<number>(count).fill(0);
    const least = new Array<number>(count).fill(0);
    for (const row of rows) {
      for (let i = 0; i < count; i += 1) {
        let line = 0;
        for (const { kind, width: own } of this.#words(row[i] ?? [], size)) {
          line = kind === 'break' ? 0 : line + own;
          wanted[i] = Math.max(wanted[i] ?? 0, line);
          if (kind === 'word') least[i] = Math.max(least[i] ?? 0, own);
        }
      }
    }
    const full = wanted.map((value) => value + 2 * inside);
    if (full.reduce((sum, value) => sum + value, 0) <= width) return full;

    // Columns narrower than an equal share get what they want; the others share the rest.
    const out = new Array<number>(count).fill(0);
    let open = [...full.keys()];
    let left = width;
    for (;;) {
      const share = left / open.length;
      const small = open.filter((i) => (full[i] ?? 0) <= share);
      if (small.length === 0) break;
      for (const i of small) {
        out[i] = full[i] ?? 0;
        left -= out[i] ?? 0;
      }
      open = open.filter((i) => !small.includes(i));
    }
    const need = open.map((i) => Math.min((least[i] ?? 0) + 2 * inside, left / open.length));
    const spare = left - need.reduce((sum, value) => sum + value, 0);
    const weight = open.reduce((sum, i) => sum + (full[i] ?? 0), 0);
    for (const [at, i] of open.entries()) {
      out[i] = (need[at] ?? 0) + (spare * (full[i] ?? 0)) / weight;
    }
    return out;
  }

  /** Space between the lines of a table and its text. */
  #inside(width: number, columns: number): number {
    return Math.min(5, width / Math.max(1, columns) / 6);
  }

  #table(
    rows: readonly (readonly (readonly Run[])[])[],
    align: readonly Align[],
    x: number,
    width: number,
    color: Rgb,
  ): void {
    const [header] = rows;
    if (!header || header.length === 0) return;
    const size = this.#layout.fontSize * 0.92;
    const height = size * 1.35;
    const inside = this.#inside(width, header.length);
    const columns = this.#columns(rows, size, width);
    const wrapped = rows.map((row) =>
      columns.map((column, i) => this.#wrap(row[i] ?? [], size, Math.max(1, column - 2 * inside))),
    );
    const tall = (cells: readonly (readonly Line[])[]): number =>
      Math.max(1, ...cells.map((lines) => lines.length)) * height + 2 * inside;

    const draw = (cells: readonly (readonly Line[])[], isHeader: boolean): void => {
      const rowHeight = tall(cells);
      let left = x;
      for (const [i, lines] of cells.entries()) {
        const column = columns[i] ?? 0;
        if (isHeader) this.#box(left, this.#y, column, rowHeight, SHADE);
        this.#frame(left, this.#y, column, rowHeight);
        for (const [n, line] of lines.entries()) {
          const spare = column - 2 * inside - lineWidth(line);
          const shift = align[i] === 'right' ? spare : align[i] === 'center' ? spare / 2 : 0;
          const top = this.#y + inside + n * height;
          this.#draw(line, left + inside + Math.max(0, shift), top, size, height, color);
        }
        left += column;
      }
      this.#y += rowHeight;
    };

    const [head = [], ...body] = wrapped;
    const page = this.#bottom - this.#top;
    // A header taller than a third of the page is not worth repeating.
    const repeated = tall(head) <= page / 3;
    const next = body[0];
    // The header stays with the first row.
    this.#need(tall(head) + (next ? Math.min(tall(next), page / 3) : 0));
    const pending: (readonly (readonly Line[])[])[] = [...body].reverse();
    if (repeated) draw(head, true);
    else pending.push(head);
    const newPage = (): void => {
      this.newPage();
      if (repeated) draw(head, true);
    };
    for (let cells = pending.pop(); cells; cells = pending.pop()) {
      const rowHeight = tall(cells);
      const whole = page - (repeated ? tall(head) : 0);
      if (this.#y + rowHeight > this.#bottom + 0.01 && rowHeight <= whole) newPage();
      const fitting = Math.floor((this.#bottom - this.#y - 2 * inside + 0.01) / height);
      if (Math.max(...cells.map((lines) => lines.length)) <= Math.max(1, fitting)) {
        draw(cells, false);
      } else if (fitting < 2 && rowHeight > whole && !this.#atTop && fitting < whole / height / 2) {
        newPage();
        pending.push(cells);
      } else {
        // Taller than a page: it goes on over the next ones.
        const part = Math.max(1, fitting);
        draw(
          cells.map((lines) => lines.slice(0, part)),
          false,
        );
        pending.push(cells.map((lines) => lines.slice(part)));
        newPage();
      }
    }
  }
}

/** Refuse a page that leaves no room for a text. @internal */
export function checkRoom({ width, height, margin, fontSize }: Layout): void {
  const room = width - margin.left - margin.right;
  const tall = height - margin.top - margin.bottom;
  if (room >= fontSize * 4 && tall >= fontSize * LINE_HEIGHT * HEADINGS.length) return;
  throw new PdfBastionError('INVALID_ARGUMENT', 'The margins leave no room for the text.', {
    details: { width: room, height: tall },
  });
}
