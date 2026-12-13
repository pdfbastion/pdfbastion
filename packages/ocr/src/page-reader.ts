/**
 * Reads the words of a document's pages: renders a page, finds which way up its text is, and
 * gives the words with their place on the page. Runs in the workers of this package, or on the
 * calling thread when there are none.
 */
import type { Rect } from '@pdfbastion/core';
import {
  composite,
  pageInfo,
  pageRuns,
  pdfiumAdapter,
  type PdfiumDocument,
  scanDpi,
} from '@pdfbastion/core/internal/pdfium';

import type { HocrLine, HocrWord } from './hocr.ts';
import { type Picture, Recognizer } from './recognizer.ts';

/** Quarter turns clockwise, in degrees. @internal */
export type Turn = 0 | 90 | 180 | 270;

/** A word, in points. @internal */
export interface TextWord {
  readonly text: string;
  readonly left: number;
  readonly right: number;
}

/** Words on one line, from left to right, in one font size. @internal */
export interface TextLine {
  /**
   * How much the page as displayed must be turned for the line to be upright. Positions are those
   * on the page once turned.
   */
  readonly turn: Turn;
  readonly size: number;
  /** The baseline is `y = baseline + slope * x`, from the top of the page: some scans lean. */
  readonly baseline: number;
  readonly slope: number;
  readonly words: readonly TextWord[];
}

/** @internal */
export interface PageText {
  /** 0-based. */
  readonly index: number;
  readonly lines: readonly TextLine[];
}

/** @internal */
export interface ReadOptions {
  /** Default: see `naturalDpi`. */
  readonly dpi: number | undefined;
  /** Leave out the words the page already has as text. */
  readonly force: boolean;
}

/** Above this, a page is read at a lower resolution (an A3 page at 400 dpi is 31 million). */
const MAX_PIXELS = 32_000_000;
/** Longest side of a picture. */
const MAX_SIDE = 20_000;

/** Letters and digits that make the direction of a page certain, when they are read well. */
const ENOUGH = 10;
/** Mean confidence of a page or a line that is read well. */
const WELL = 0.7;
/**
 * Mean confidence under which a page holds no readable text: a photo, or text in another script.
 * Single words are not judged: the engine is sometimes right and not confident at all.
 */
const READ = 0.4;
/** How much better another direction must be read to be preferred to the page as it is. */
const CLEARLY_BETTER = 1.5;

/** How far a font reaches above and below the baseline, as shares of its size. */
const ABOVE = 0.9;
const BELOW = 0.22;

/** Words overlap a little in slanted or tight text: up to this share of the size. */
const OVERLAP = 0.15;

/** A line is level when it rises or falls by less than this share of its size. */
const LEVEL = 0.1;

/** Letters and digits: a "word" without any is a dash, a bullet or noise. */
const READABLE = /[\p{L}\p{N}]/u;

interface Quality {
  /** Letters and digits. */
  readonly letters: number;
  /** Their mean confidence. */
  readonly confidence: number;
}

function quality(lines: readonly HocrLine[]): Quality {
  let letters = 0;
  let sum = 0;
  for (const word of lines.flatMap((line) => line.words)) {
    const count = [...word.text].filter((char) => READABLE.test(char)).length;
    letters += count;
    sum += count * word.confidence;
  }
  return { letters, confidence: letters === 0 ? 0 : sum / letters };
}

/** A page read once turned by `turn`. */
interface Attempt extends Quality {
  readonly turn: Turn;
  readonly lines: readonly HocrLine[];
}

/** The angle of most of the letters. */
function mainAngle(lines: readonly HocrLine[]): Turn {
  let main: Turn = 0;
  let most = 0;
  for (const angle of [0, 90, 180, 270] as const) {
    const { letters } = quality(lines.filter((line) => line.angle === angle));
    if (letters <= most) continue;
    most = letters;
    main = angle;
  }
  return main;
}

/**
 * Resolution to read a page at. Scans are read at their own: resampling by another ratio blurs or
 * breaks the letters, and the engine then misses whole lines.
 */
function naturalDpi(scan: number | undefined): number {
  if (scan === undefined) return 300;
  let dpi = scan;
  while (dpi < 200) dpi *= 2;
  while (dpi > 450) dpi /= 2;
  return dpi;
}

/** A picture turned clockwise. */
function turned(picture: Picture, turn: Turn): Picture {
  if (turn === 0) return picture;
  const { width, height } = picture;
  const from = new Uint32Array(picture.data.buffer, picture.data.byteOffset, width * height);
  const to = new Uint32Array(width * height);
  if (turn === 180) {
    to.set(from);
    to.reverse();
    return { width, height, data: new Uint8ClampedArray(to.buffer) };
  }
  for (let y = 0; y < height; y += 1) {
    const column = turn === 90 ? height - 1 - y : y;
    for (let x = 0; x < width; x += 1) {
      const row = turn === 90 ? x : width - 1 - x;
      to[row * height + column] = from[y * width + x] ?? 0;
    }
  }
  return { width: height, height: width, data: new Uint8ClampedArray(to.buffer) };
}

/** A box of a `width` × `height` page, on the page turned clockwise. */
function turnedRect(rect: Rect, turn: Turn, width: number, height: number): Rect {
  const { x, y, width: w, height: h } = rect;
  switch (turn) {
    case 0:
      return rect;
    case 90:
      return { x: height - y - h, y: x, width: h, height: w };
    case 180:
      return { x: width - x - w, y: height - y - h, width: w, height: h };
    case 270:
      return { x: y, y: width - x - w, width: h, height: w };
  }
}

/** Whether the middle of a word is in one of the boxes. */
function covered(word: HocrWord, boxes: readonly Rect[], points: number): boolean {
  const x = ((word.left + word.right) / 2) * points;
  const y = ((word.top + word.bottom) / 2) * points;
  return boxes.some(
    (box) => x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height,
  );
}

function addTurns(a: Turn, b: Turn): Turn {
  return ((a + b) % 360) as Turn;
}

/** A line whose text runs up, down or upside down in a picture, in the picture turned upright. */
function upright(line: HocrLine, picture: Picture): HocrLine {
  if (line.angle === 0) return line;
  const words = line.words.map((word) => {
    const { x, y, width, height } = turnedRect(
      { x: word.left, y: word.top, width: word.right - word.left, height: word.bottom - word.top },
      line.angle,
      picture.width,
      picture.height,
    );
    return { ...word, left: x, top: y, right: x + width, bottom: y + height };
  });
  const bottom = Math.max(...words.map((word) => word.bottom));
  return { ...line, words, baseline: bottom - line.descent };
}

/**
 * The words from left to right. In right-to-left scripts, the engine sometimes gives a word a box
 * that also covers the ones after it: such a box ends where the next word starts.
 */
function separate(words: readonly HocrWord[], size: number): HocrWord[] {
  const sorted = [...words].sort((a, b) => a.left - b.left);
  return sorted.map((word, i) => {
    const next = sorted[i + 1]?.left ?? Infinity;
    return next > word.left && word.right - next > OVERLAP * size ? { ...word, right: next } : word;
  });
}

/**
 * @param line An upright line.
 * @param turn How much the page was turned for it to be upright.
 * @param points Points per pixel.
 */
function textLine(line: HocrLine, turn: Turn, points: number): TextLine {
  const words = separate(line.words, line.size);
  const first = Math.min(...words.map((word) => word.left));
  const last = Math.max(...words.map((word) => word.right));
  // Level lines are kept level: their text then reads better in other software.
  const level = Math.abs(line.slope) * (last - first) < LEVEL * line.size;
  const slope = level ? 0 : line.slope;
  const baseline = level ? line.baseline + (line.slope * (first + last)) / 2 : line.baseline;
  // The text must cover the words in the picture: `redact()` removes what is under it. Boxes that
  // also hold a ruled line or a stain do not count for more than half a line.
  const needed = words.map((word) => {
    const y = baseline + (slope * (word.left + word.right)) / 2;
    return Math.max((y - word.top) / ABOVE, (word.bottom - y) / BELOW);
  });
  const size = Math.max(line.size, Math.min(line.size * 1.5, Math.max(...needed)));
  return {
    turn,
    size: size * points,
    baseline: baseline * points,
    slope,
    words: words.map(({ text, left, right }) => ({
      text,
      left: left * points,
      right: right * points,
    })),
  };
}

/** @internal */
export class PageReader {
  readonly #doc: PdfiumDocument;
  readonly #recognizer: Recognizer;
  readonly #options: ReadOptions;

  private constructor(doc: PdfiumDocument, recognizer: Recognizer, options: ReadOptions) {
    this.#doc = doc;
    this.#recognizer = recognizer;
    this.#options = options;
  }

  /**
   * @param pdf A document that opens without a password.
   * @param language Content of a Tesseract language file.
   */
  static async open(
    pdf: Uint8Array,
    language: Uint8Array,
    options: ReadOptions,
  ): Promise<PageReader> {
    const recognizer = await Recognizer.create(language);
    try {
      return new PageReader(await pdfiumAdapter.open(pdf, {}), recognizer, options);
    } catch (error) {
      recognizer.close();
      throw error;
    }
  }

  /** The words of a page (0-based `index`). */
  read(index: number): PageText {
    const { width, height } = pageInfo(this.#doc, index);
    const scale = Math.min(
      (this.#options.dpi ?? naturalDpi(scanDpi(this.#doc, index))) / 72,
      Math.sqrt(MAX_PIXELS / (width * height)) * 0.999,
      (MAX_SIDE - 1) / Math.max(width, height),
    );
    const picture = pdfiumAdapter.renderPage(this.#doc, index, scale, MAX_PIXELS);
    composite(picture, '#ffffff');
    const { turn, lines } = this.#readTurned(picture, scale * 72);

    const points = 1 / scale;
    const known = this.#options.force
      ? pageRuns(this.#doc, index, index + 1).map((run) =>
          turnedRect(run.area, turn, width, height),
        )
      : [];
    const read =
      turn % 180 === 0 ? picture : { ...picture, width: picture.height, height: picture.width };
    return {
      index,
      lines: lines.flatMap((line) => {
        const words = line.words.filter((word) => !covered(word, known, points));
        if (!words.some((word) => READABLE.test(word.text))) return [];
        return [textLine(upright({ ...line, words }, read), addTurns(turn, line.angle), points)];
      }),
    };
  }

  close(): void {
    this.#recognizer.close();
    void pdfiumAdapter.close(this.#doc);
  }

  /**
   * Reads a page as it is, then turned when that gives little or nothing. The engine also reads
   * lines that run up or down, but less well: when they are the main ones, the page is turned.
   */
  #readTurned(picture: Picture, dpi: number): Attempt {
    const read = (turn: Turn): Attempt => {
      const lines = this.#recognizer.read(turned(picture, turn), dpi);
      return { turn, lines, ...quality(lines) };
    };
    const score = ({ letters, confidence }: Attempt): number => letters * confidence ** 2;

    let best = read(0);
    for (const turn of [90, 270, 180] as const) {
      if (best.letters >= ENOUGH && best.confidence >= WELL) break;
      const attempt = read(turn);
      const toBeat = score(best) * (best.turn === 0 ? CLEARLY_BETTER : 1);
      if (score(attempt) > toBeat) best = attempt;
    }
    const angle = mainAngle(best.lines);
    if (angle !== 0) {
      const attempt = read(addTurns(best.turn, angle));
      if (mainAngle(attempt.lines) === 0 && score(attempt) > score(best) / CLEARLY_BETTER) {
        best = attempt;
      }
    }
    // On a page that cannot be read, keep the few lines that can.
    if (best.confidence >= READ) return best;
    return { ...best, lines: best.lines.filter((line) => quality([line]).confidence >= WELL) };
  }
}
