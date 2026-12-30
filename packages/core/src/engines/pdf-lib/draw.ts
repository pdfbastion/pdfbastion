/**
 * Drawing on existing pages with pdf-lib, in the public coordinate frame: PDF points, origin at
 * the top-left corner of the page **as displayed** (crop box and `/Rotate` applied), y down.
 *
 * Each operation collects its drawing in a `PageCanvas` and writes it as one content stream of
 * its own, wrapped in `q … Q`, either after the page content or before it (`behind`). The page's
 * existing content is wrapped in `q … Q` first, so a graphics state it leaves changed (a
 * transformation, a clip) cannot move what is drawn on top. Shared by the content operations
 * and `@pdfbastion/forms` (`signVisual`). `@pdfbastion/annotate` draws annotation appearances with
 * the same kit (`AppearanceCanvas`).
 */
import {
  concatTransformationMatrix,
  degrees,
  drawObject,
  drawText,
  type PDFDocument,
  type PDFFont,
  PDFArray,
  PDFDict,
  PDFName,
  PDFNumber,
  type PDFOperator,
  type PDFPage,
  type PDFRef,
  type PDFStream,
  popGraphicsState,
  pushGraphicsState,
  rgb,
  type RGB,
  setGraphicsState,
  type StandardFonts,
} from '@cantoo/pdf-lib';

import type { Anchor, Color, Rect } from '../../api/geometry.ts';
import type { StandardFont } from '../../api/operations.ts';
import type { OperationContext } from '../../api/plugin.ts';
import type { InputRef } from '../../api/recipe.ts';
import { PdfBastionError } from '../../errors.ts';
import { parseColor } from '../../runtime/color.ts';
import type { PdfLibDocument } from './document.ts';
import { type EmbeddedImage, orientationMatrix, type StoredImage } from './images.ts';
import { normalizedRotation } from './info.ts';

/** `[a b c d e f]` of a PDF transformation (`cm`). @internal */
export type Matrix = readonly [number, number, number, number, number, number];

/** `m` then `n`: the matrix of applying `m` first, then `n`. @internal */
export function multiply(m: Matrix, n: Matrix): Matrix {
  return [
    m[0] * n[0] + m[1] * n[2],
    m[0] * n[1] + m[1] * n[3],
    m[2] * n[0] + m[3] * n[2],
    m[2] * n[1] + m[3] * n[3],
    m[4] * n[0] + m[5] * n[2] + n[4],
    m[4] * n[1] + m[5] * n[3] + n[5],
  ];
}

/** Rotation by `angle` degrees counter-clockwise around (x, y), y up. @internal */
export function rotationAround(angle: number, x: number, y: number): Matrix {
  const radians = (angle * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  return [cos, sin, -sin, cos, x - cos * x + sin * y, y - sin * x - cos * y];
}

/**
 * A page as displayed: its size, and the matrix from "displayed, y up" coordinates (origin at the
 * bottom-left corner of the displayed page) to the page's user space.
 *
 * @internal
 */
export interface PageFrame {
  readonly width: number;
  readonly height: number;
  readonly matrix: Matrix;
}

/**
 * @param turn Degrees clockwise, multiple of 90, to turn the displayed page by: the frame of a page
 *   scanned sideways, once upright.
 * @internal
 */
export function pageFrame(page: PDFPage, turn = 0): PageFrame {
  const { x, y, width: w, height: h } = page.getCropBox();
  switch (normalizedRotation(page.getRotation().angle + turn)) {
    case 90:
      return { width: h, height: w, matrix: [0, 1, -1, 0, x + w, y] };
    case 180:
      return { width: w, height: h, matrix: [-1, 0, 0, -1, x + w, y + h] };
    case 270:
      return { width: h, height: w, matrix: [0, -1, 1, 0, x, y + h] };
    default:
      return { width: w, height: h, matrix: [1, 0, 0, 1, x, y] };
  }
}

/** A color for pdf-lib and its alpha (0–1). @internal */
export function pdfColor(color: Color): { readonly color: RGB; readonly alpha: number } {
  const [r, g, b, a] = parseColor(color);
  return { color: rgb(r / 255, g / 255, b / 255), alpha: a / 255 };
}

/**
 * Collects drawing in the public coordinate frame of a page, with the resources (fonts, images,
 * graphics states) it uses. `PageCanvas` writes it into the page, `AppearanceCanvas` into an
 * annotation appearance.
 *
 * @internal
 */
export abstract class Canvas {
  readonly frame: PageFrame;
  protected readonly pdf: PDFDocument;
  protected readonly operators: PDFOperator[] = [];
  readonly #fonts = new Map<PDFFont, PDFName>();
  readonly #images = new Map<StoredImage, PDFName>();
  readonly #forms = new Map<PDFRef, PDFName>();
  readonly #states = new Map<string, PDFName>();

  constructor(pdf: PDFDocument, frame: PageFrame) {
    this.pdf = pdf;
    this.frame = frame;
  }

  /** Name a resource in the resource dictionary this drawing will use. */
  protected abstract resource(
    kind: 'Font' | 'XObject' | 'ExtGState',
    tag: string,
    value: PDFRef | PDFDict,
  ): PDFName;

  /** Y in "displayed, y up" coordinates of a public (y down) coordinate. */
  up(y: number): number {
    return this.frame.height - y;
  }

  push(...operators: PDFOperator[]): void {
    this.operators.push(...operators);
  }

  fontName(font: PDFFont): PDFName {
    let key = this.#fonts.get(font);
    if (!key) {
      key = this.resource('Font', font.name, font.ref);
      this.#fonts.set(font, key);
    }
    return key;
  }

  imageName(image: StoredImage): PDFName {
    let key = this.#images.get(image);
    if (!key) {
      key = this.resource('XObject', 'Image', image.ref);
      this.#images.set(image, key);
    }
    return key;
  }

  /** Name of a form XObject (an annotation appearance being flattened). */
  formName(ref: PDFRef): PDFName {
    let key = this.#forms.get(ref);
    if (!key) {
      key = this.resource('XObject', 'Form', ref);
      this.#forms.set(ref, key);
    }
    return key;
  }

  /**
   * Graphics state with fill (`ca`) and stroke (`CA`) opacity, and a blend mode; `undefined` when
   * it would change nothing.
   */
  opacity(fill: number, stroke: number = fill, blend?: 'Multiply'): PDFName | undefined {
    if (fill >= 1 && stroke >= 1 && blend === undefined) return undefined;
    const id = `${fill}/${stroke}/${blend ?? ''}`;
    let key = this.#states.get(id);
    if (!key) {
      const state = this.pdf.context.obj({
        Type: 'ExtGState',
        ca: fill,
        CA: stroke,
        ...(blend === undefined ? {} : { BM: blend }),
      });
      key = this.resource('ExtGState', 'GS', state);
      this.#states.set(id, key);
    }
    return key;
  }

  /** The collected operators, in the page's user space, wrapped in `q … Q`. */
  protected content(): PDFOperator[] {
    return [
      pushGraphicsState(),
      concatTransformationMatrix(...this.frame.matrix),
      ...this.operators,
      popGraphicsState(),
    ];
  }
}

/** Identity: drawing directly in the page's user space. */
const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

/**
 * Collects one operation's drawing on one page. With `userSpace`, coordinates are the page's own
 * user space (y up, no rotation applied) instead of the public frame. With `turn`, they are those
 * of the displayed page turned clockwise by this many degrees.
 *
 * @internal
 */
export class PageCanvas extends Canvas {
  readonly page: PDFPage;

  constructor(
    pdf: PDFDocument,
    page: PDFPage,
    options: { readonly userSpace?: boolean; readonly turn?: number } = {},
  ) {
    const frame = pageFrame(page, options.turn);
    super(pdf, options.userSpace ? { ...frame, matrix: IDENTITY } : frame);
    this.page = page;
  }

  protected resource(
    kind: 'Font' | 'XObject' | 'ExtGState',
    tag: string,
    value: PDFRef | PDFDict,
  ): PDFName {
    const node = this.page.node;
    if (kind === 'Font') return node.newFontDictionary(tag, value as PDFRef);
    if (kind === 'XObject') return node.newXObject(tag, value as PDFRef);
    return node.newExtGState(tag, value);
  }

  /** Write the collected drawing to the page; nothing when empty. */
  finish(options: { readonly behind?: boolean } = {}): void {
    if (this.operators.length === 0) return;
    const stream = this.pdf.context.contentStream(this.content());
    const ref: PDFRef = this.pdf.context.register(stream);
    // Normalizing makes /Contents an array and wraps the existing content in q … Q. A blank
    // page may have no /Contents at all.
    const node = this.page.node;
    let contents = node.normalizedEntries().Contents;
    if (!contents) {
      contents = this.pdf.context.obj([]);
      node.set(PDFName.of('Contents'), contents);
    }
    if (options.behind) contents.insert(0, ref);
    else contents.push(ref);
    this.operators.length = 0;
  }
}

/**
 * Collects the appearance of an annotation on a page: a form XObject whose bounding box is the
 * annotation rectangle, in the page's user space, so viewers draw it where it is, whatever the
 * page rotation.
 *
 * @internal
 */
export class AppearanceCanvas extends Canvas {
  readonly #resources: PDFDict;
  readonly #counts = new Map<string, number>();

  /** With `userSpace`, coordinates are the page's own user space, as in `PageCanvas`. */
  constructor(pdf: PDFDocument, page: PDFPage, options: { readonly userSpace?: boolean } = {}) {
    const frame = pageFrame(page);
    super(pdf, options.userSpace ? { ...frame, matrix: IDENTITY } : frame);
    this.#resources = pdf.context.obj({});
  }

  protected resource(
    kind: 'Font' | 'XObject' | 'ExtGState',
    tag: string,
    value: PDFRef | PDFDict,
  ): PDFName {
    let dict = this.#resources.lookupMaybe(PDFName.of(kind), PDFDict);
    if (!dict) {
      dict = this.pdf.context.obj({});
      this.#resources.set(PDFName.of(kind), dict);
    }
    const prefix = tag.replace(/[^A-Za-z]/g, '').slice(0, 8) || 'R';
    const count = (this.#counts.get(prefix) ?? 0) + 1;
    this.#counts.set(prefix, count);
    const key = PDFName.of(`${prefix}${count}`);
    dict.set(key, value);
    return key;
  }

  /** Register the appearance stream; `rect` is the annotation rectangle in user space. */
  finish(rect: UserRect): PDFRef {
    const stream = this.pdf.context.formXObject(this.content(), {
      BBox: [rect.left, rect.bottom, rect.right, rect.top],
      Resources: this.#resources,
    });
    return this.pdf.context.register(stream);
  }
}

/** A rectangle in a page's user space (y up). @internal */
export interface UserRect {
  readonly left: number;
  readonly bottom: number;
  readonly right: number;
  readonly top: number;
}

/** A public point (displayed page, y down) in the page's user space. @internal */
export function toUserSpace(frame: PageFrame, x: number, y: number): [number, number] {
  const [a, b, c, d, e, f] = frame.matrix;
  const up = frame.height - y;
  return [a * x + c * up + e, b * x + d * up + f];
}

/**
 * A user-space rectangle in the public frame (displayed page, from the top-left, y down). The
 * frame's matrix is a rotation by a multiple of 90° and a translation, so its inverse is its
 * transpose.
 *
 * @internal
 */
export function toPublicRect(frame: PageFrame, rect: UserRect): Rect {
  const [a, b, c, d, e, f] = frame.matrix;
  const corners = [
    [rect.left, rect.bottom],
    [rect.right, rect.top],
  ].map(([ux = 0, uy = 0]) => {
    const dx = ux - e;
    const dy = uy - f;
    return [a * dx + b * dy, frame.height - (c * dx + d * dy)] as const;
  });
  const xs = corners.map(([x]) => x);
  const ys = corners.map(([, y]) => y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

/** The user-space rectangle that holds these public points, widened by `margin`. @internal */
export function userBounds(
  frame: PageFrame,
  points: readonly { readonly x: number; readonly y: number }[],
  margin = 0,
): UserRect {
  const user = points.map((point) => toUserSpace(frame, point.x, point.y));
  const xs = user.map(([x]) => x);
  const ys = user.map(([, y]) => y);
  return {
    left: Math.min(...xs) - margin,
    bottom: Math.min(...ys) - margin,
    right: Math.max(...xs) + margin,
    top: Math.max(...ys) + margin,
  };
}

// ─── appearances ───────────────────────────────────────────────────────────────────────────

function numbers(array: PDFArray | undefined, count: number): number[] | undefined {
  if (array?.size() !== count) return undefined;
  const values = array.asArray().map((item) => (item instanceof PDFNumber ? item.asNumber() : NaN));
  return values.every(Number.isFinite) ? values : undefined;
}

/**
 * Matrix placing an appearance on the page (PDF 32000-1, 12.5.5): its bounding box, transformed
 * by its own matrix, is fitted into the annotation rectangle.
 *
 * @internal
 */
export function appearancePlacement(annotation: PDFDict, form: PDFStream): Matrix | undefined {
  const rect = numbers(annotation.lookupMaybe(PDFName.of('Rect'), PDFArray), 4);
  const bbox = numbers(form.dict.lookupMaybe(PDFName.of('BBox'), PDFArray), 4);
  if (!rect || !bbox) return undefined;
  const [a = 1, b = 0, c = 0, d = 1, e = 0, f = 0] =
    numbers(form.dict.lookupMaybe(PDFName.of('Matrix'), PDFArray), 6) ?? [];
  const [bx1 = 0, by1 = 0, bx2 = 0, by2 = 0] = bbox;
  const transformed = [
    [bx1, by1],
    [bx2, by1],
    [bx1, by2],
    [bx2, by2],
  ].map(([x = 0, y = 0]) => [a * x + c * y + e, b * x + d * y + f] as const);
  const xs = transformed.map(([x]) => x);
  const ys = transformed.map(([, y]) => y);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  const boxWidth = Math.max(...xs) - minX;
  const boxHeight = Math.max(...ys) - minY;
  const [rx1 = 0, ry1 = 0, rx2 = 0, ry2 = 0] = rect;
  const left = Math.min(rx1, rx2);
  const bottom = Math.min(ry1, ry2);
  const width = Math.abs(rx2 - rx1);
  const height = Math.abs(ry2 - ry1);
  if (boxWidth <= 0 || boxHeight <= 0 || width <= 0 || height <= 0) return undefined;
  const sx = width / boxWidth;
  const sy = height / boxHeight;
  return [sx, 0, 0, sy, left - minX * sx, bottom - minY * sy];
}

// ─── fonts ─────────────────────────────────────────────────────────────────────────────────

/** Font as recipes give it: a standard font name or a font file input. @internal */
export type JsonFont = StandardFont | { file: InputRef };

/** A font ready to draw with. @internal */
export interface LoadedFont {
  readonly font: PDFFont;
  /** One of the 14 standard fonts (WinAnsi, or the Symbol/ZapfDingbats encodings). */
  readonly standard: boolean;
  /** Code points the font can draw. */
  readonly characters: ReadonlySet<number>;
}

const fonts = new WeakMap<PDFDocument, Map<string, Promise<LoadedFont>>>();

/**
 * Whether fontkit can keep only the glyphs that are used. It fails on a few fonts, such as the
 * Courier New of macOS, and only says so when the document is saved.
 */
function canBeSubset(fontkit: { create(bytes: Uint8Array): unknown }, bytes: Uint8Array): boolean {
  try {
    const font = fontkit.create(bytes) as { createSubset(): { encode(): unknown } };
    font.createSubset().encode();
    return true;
  } catch {
    return false;
  }
}

async function embedFontFile(ctx: DrawingContext, ref: InputRef): Promise<LoadedFont> {
  const pdf = ctx.doc.pdf;
  const bytes = await ctx.readInput(ref);
  const { default: fontkit } = await import('@cantoo/fontkit');
  pdf.registerFontkit(fontkit);
  try {
    const font = await pdf.embedFont(bytes, { subset: canBeSubset(fontkit, bytes) });
    const characters = new Set(font.getCharacterSet());
    // A font made of pictures only, such as the NISC18030 of macOS, opens but has no measures.
    font.heightAtSize(1);
    return { font, standard: false, characters };
  } catch (cause) {
    throw new PdfBastionError(
      'INVALID_INPUT',
      `Font input "${ref.$input}" is not a TrueType, OpenType or WOFF font that can be embedded.`,
      { details: { input: ref.$input }, cause },
    );
  }
}

/** What fonts and images need: the document, and the files given with the options. @internal */
export type DrawingContext = Pick<OperationContext<PdfLibDocument>, 'doc' | 'readInput'>;

/**
 * Embed a font once per document. Default `'Helvetica'`. Font files are embedded as a subset of
 * the glyphs drawn, through `@cantoo/fontkit`, loaded on first use.
 *
 * @internal
 */
export function loadFont(
  ctx: DrawingContext,
  font: JsonFont | undefined = 'Helvetica',
): Promise<LoadedFont> {
  const pdf = ctx.doc.pdf;
  let cache = fonts.get(pdf);
  if (!cache) {
    cache = new Map();
    fonts.set(pdf, cache);
  }
  const key = typeof font === 'string' ? `standard:${font}` : `file:${font.file.$input}`;
  let pending = cache.get(key);
  if (!pending) {
    pending =
      typeof font === 'string'
        ? pdf.embedFont(font as StandardFonts).then((embedded) => ({
            font: embedded,
            standard: true,
            characters: new Set(embedded.getCharacterSet()),
          }))
        : embedFontFile(ctx, font.file);
    pending.catch(() => cache.delete(key));
    cache.set(key, pending);
  }
  return pending;
}

function describeCharacter(char: string): string {
  const code = char.codePointAt(0) ?? 0;
  return `"${char}" (U+${code.toString(16).toUpperCase().padStart(4, '0')})`;
}

/**
 * Throws `INVALID_ARGUMENT` naming the first character the font cannot draw. Line breaks are
 * allowed (they separate lines).
 *
 * @internal
 */
export function assertDrawable(loaded: LoadedFont, text: string, what: string): void {
  for (const char of text) {
    if (char === '\n' || char === '\r') continue;
    const code = char.codePointAt(0) ?? 0;
    if (loaded.characters.has(code)) continue;
    throw new PdfBastionError(
      'INVALID_ARGUMENT',
      loaded.standard
        ? `${what}: ${describeCharacter(char)} is not available in the standard PDF fonts, which only cover Latin-1 (WinAnsi). Pass a font file that has it: font: { file }.`
        : `${what}: the font has no glyph for ${describeCharacter(char)}.`,
      { details: { character: char, codePoint: code } },
    );
  }
}

// ─── text ──────────────────────────────────────────────────────────────────────────────────

/** Lines of text laid out at a size. @internal */
export interface TextBlock {
  readonly lines: readonly { readonly text: string; readonly width: number }[];
  readonly size: number;
  /** Widest line. */
  readonly width: number;
  /** From the top of the first line to the bottom (descender) of the last. */
  readonly height: number;
  /** Baseline of the first line below the top. */
  readonly ascent: number;
  /** Distance between two baselines. */
  readonly lineAdvance: number;
}

function wrapParagraph(
  font: PDFFont,
  paragraph: string,
  size: number,
  maxWidth: number | undefined,
): string[] {
  if (maxWidth === undefined) return [paragraph];
  const width = (text: string): number => font.widthOfTextAtSize(text, size);
  const lines: string[] = [];
  let line = '';
  for (const word of paragraph.split(/ +/)) {
    const candidate = line === '' ? word : `${line} ${word}`;
    if (width(candidate) <= maxWidth) {
      line = candidate;
      continue;
    }
    if (line !== '') lines.push(line);
    // A word wider than the box is broken between characters.
    line = '';
    for (const char of word) {
      if (line !== '' && width(line + char) > maxWidth) {
        lines.push(line);
        line = '';
      }
      line += char;
    }
  }
  lines.push(line);
  return lines;
}

/**
 * Split on line breaks and, with `maxWidth`, wrap between words. `lineHeight` is a multiple of
 * the font size (default 1.2).
 *
 * @internal
 */
export function layoutText(
  font: PDFFont,
  text: string,
  size: number,
  options: {
    readonly maxWidth?: number | undefined;
    readonly lineHeight?: number | undefined;
  } = {},
): TextBlock {
  const lines = text
    .split(/\r\n|\r|\n/)
    .flatMap((paragraph) => wrapParagraph(font, paragraph, size, options.maxWidth))
    .map((line) => ({ text: line, width: font.widthOfTextAtSize(line, size) }));
  const ascent = font.heightAtSize(size, { descender: false });
  const descent = font.heightAtSize(size) - ascent;
  const lineAdvance = size * (options.lineHeight ?? 1.2);
  return {
    lines,
    size,
    width: Math.max(0, ...lines.map((line) => line.width)),
    height: ascent + (lines.length - 1) * lineAdvance + descent,
    ascent,
    lineAdvance,
  };
}

/** How a text block is drawn. Coordinates are public ones (y down). @internal */
export interface TextPlacement {
  /** Left edge of the box the lines are aligned in. */
  readonly left: number;
  /** Top of the first line. */
  readonly top: number;
  /** Width of the box the lines are aligned in; the widest line when omitted. */
  readonly boxWidth?: number | undefined;
  readonly align?: 'left' | 'center' | 'right' | undefined;
  /** Degrees clockwise, around `pivot` (default: the top-left corner). */
  readonly rotate?: number | undefined;
  readonly pivot?: { readonly x: number; readonly y: number } | undefined;
  readonly color?: Color | undefined;
  readonly opacity?: number | undefined;
}

/** @internal */
export function drawTextBlock(
  canvas: Canvas,
  font: PDFFont,
  block: TextBlock,
  placement: TextPlacement,
): void {
  const { color, alpha } = pdfColor(placement.color ?? '#000000');
  const state = canvas.opacity(alpha * (placement.opacity ?? 1));
  const key = canvas.fontName(font);
  // PDF turns the other way.
  const angle = placement.rotate ? -placement.rotate : 0;
  const pivot = placement.pivot ?? { x: placement.left, y: placement.top };
  const turn = rotationAround(angle, pivot.x, canvas.up(pivot.y));
  const boxWidth = placement.boxWidth ?? block.width;
  for (const [i, line] of block.lines.entries()) {
    if (line.text === '') continue;
    const offset =
      placement.align === 'center'
        ? (boxWidth - line.width) / 2
        : placement.align === 'right'
          ? boxWidth - line.width
          : 0;
    const x = placement.left + offset;
    const y = canvas.up(placement.top + block.ascent + i * block.lineAdvance);
    canvas.push(
      ...drawText(font.encodeText(line.text), {
        color,
        font: key,
        size: block.size,
        rotate: degrees(angle),
        xSkew: degrees(0),
        ySkew: degrees(0),
        x: turn[0] * x + turn[2] * y + turn[4],
        y: turn[1] * x + turn[3] * y + turn[5],
        ...(state ? { graphicsState: state } : {}),
      }),
    );
  }
}

// ─── images ────────────────────────────────────────────────────────────────────────────────

/**
 * Draw an embedded image in a box (public coordinates, y down), stretched to it, upright as
 * displayed, rotated `rotate` degrees clockwise around the box center.
 *
 * @internal
 */
export function drawImageBox(
  canvas: Canvas,
  embedded: EmbeddedImage,
  box: { readonly x: number; readonly y: number; readonly width: number; readonly height: number },
  options: { readonly opacity?: number | undefined; readonly rotate?: number | undefined } = {},
): void {
  const bottom = canvas.up(box.y + box.height);
  let matrix: Matrix = orientationMatrix(
    embedded.orientation,
    box.x,
    bottom,
    box.width,
    box.height,
  );
  if (options.rotate) {
    matrix = multiply(
      matrix,
      rotationAround(-options.rotate, box.x + box.width / 2, bottom + box.height / 2),
    );
  }
  const state = canvas.opacity(options.opacity ?? 1);
  canvas.push(
    pushGraphicsState(),
    ...(state ? [setGraphicsState(state)] : []),
    concatTransformationMatrix(...matrix),
    drawObject(canvas.imageName(embedded.image)),
    popGraphicsState(),
  );
}

/** Largest size of `width × height` that fits in `maxWidth × maxHeight`. @internal */
export function containSize(
  width: number,
  height: number,
  maxWidth: number,
  maxHeight: number,
): { width: number; height: number } {
  const scale = Math.min(maxWidth / width, maxHeight / height);
  return { width: width * scale, height: height * scale };
}

// ─── anchors ───────────────────────────────────────────────────────────────────────────────

/**
 * Top-left corner (public coordinates) of a `width × height` box placed at an anchor of the
 * displayed page, `margin` points from the edges it touches.
 *
 * @internal
 */
export function anchorBox(
  anchor: Anchor,
  frame: PageFrame,
  width: number,
  height: number,
  margin: number,
): { x: number; y: number } {
  const [vertical, horizontal] = anchor.includes('-')
    ? (anchor.split('-') as [string, string])
    : anchor === 'left' || anchor === 'right'
      ? ['center', anchor]
      : [anchor, 'center'];
  const x =
    horizontal === 'left'
      ? margin
      : horizontal === 'right'
        ? frame.width - margin - width
        : (frame.width - width) / 2;
  const y =
    vertical === 'top'
      ? margin
      : vertical === 'bottom'
        ? frame.height - margin - height
        : (frame.height - height) / 2;
  return { x, y };
}

/** Text alignment that matches an anchor's side. @internal */
export function anchorAlign(anchor: Anchor): 'left' | 'center' | 'right' {
  if (anchor.endsWith('left')) return 'left';
  if (anchor.endsWith('right')) return 'right';
  return 'center';
}
