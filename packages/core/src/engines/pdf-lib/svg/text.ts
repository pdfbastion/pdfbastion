/** The text of an SVG drawing: which characters go where, in which font. */
import type { XmlElement } from '../../../runtime/xml.ts';
import type { LoadedFont } from '../draw.ts';
import { type Bounds, boxOf } from './path.ts';
import { length, type Style } from './style.ts';

/** Characters drawn together, from one point. @internal */
export interface TextRun {
  readonly text: string;
  readonly style: Style;
  readonly font: LoadedFont;
  readonly size: number;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  /** Degrees clockwise. */
  readonly rotate: number;
  readonly spacing: number;
  /** Horizontal scale of the letters, 1 by default. */
  readonly stretch: number;
}

/** What laying out a text needs from the drawing. @internal */
export interface TextTools {
  style(element: XmlElement, parent: Style, ancestors: readonly XmlElement[]): Style;
  font(style: Style): Promise<LoadedFont>;
  clean(text: string, font: LoadedFont): string;
  /** Something the text asks for is not drawn. */
  skipped(what: string): void;
  readonly view: { readonly width: number; readonly height: number };
}

type List = readonly (number | undefined)[];
interface Scope {
  readonly start: number;
  readonly lists: Readonly<Record<'x' | 'y' | 'dx' | 'dy' | 'rotate', List>>;
}

interface Piece {
  text: string;
  readonly style: Style;
  readonly size: number;
  readonly x: number | undefined;
  readonly y: number | undefined;
  readonly dx: number;
  readonly dy: number;
  readonly rotate: number;
  readonly shift: number;
}

const emOf = (style: Style): number => Number(style.get('font-size') ?? 16);

/** How far under the given point the letters stand, in sizes of the font. */
const BASELINES: Readonly<Record<string, number>> = {
  middle: 0.26,
  central: 0.35,
  hanging: 0.75,
  mathematical: 0.5,
  'text-before-edge': 0.9,
  'before-edge': 0.9,
  'text-top': 0.9,
  'text-after-edge': -0.22,
  'after-edge': -0.22,
  ideographic: -0.22,
  'text-bottom': -0.22,
};

function shiftOf(style: Style, size: number): number {
  const baseline = style.get('alignment-baseline') ?? style.get('dominant-baseline') ?? '';
  const down = (Object.hasOwn(BASELINES, baseline) ? (BASELINES[baseline] ?? 0) : 0) * size;
  const raise = style.get('baseline-shift');
  if (raise === undefined || raise === 'baseline') return down;
  if (raise === 'super') return down - 0.4 * size;
  if (raise === 'sub') return down + 0.2 * size;
  return down - (length(raise, size, size) ?? 0);
}

/** Width at size 1. Standard fonts are drawn without the kerning that pdf-lib counts. */
function widthOf({ font, standard }: LoadedFont, text: string): number {
  if (!standard) return font.widthOfTextAtSize(text, 1000) / 1000;
  let width = 0;
  for (const char of text) width += font.widthOfTextAtSize(char, 1000) / 1000;
  return width;
}

class Collector {
  readonly pieces: Piece[] = [];
  readonly #tools: TextTools;
  readonly #scopes: Scope[] = [];
  #count = 0;
  /** Spaces that follow a space, or that start the text, are not drawn. */
  #afterSpace = true;

  constructor(tools: TextTools) {
    this.#tools = tools;
  }

  element(
    element: XmlElement,
    style: Style,
    ancestors: readonly XmlElement[],
    keepSpaces: boolean,
  ): void {
    const em = emOf(style);
    const list = (name: string, whole: number): List =>
      (element.attributes.get(name) ?? '')
        .split(/[\s,]+/)
        .filter((part) => part !== '')
        .map((part) => length(part, whole, em));
    const { width, height } = this.#tools.view;
    this.#scopes.push({
      start: this.#count,
      lists: {
        x: list('x', width),
        y: list('y', height),
        dx: list('dx', width),
        dy: list('dy', height),
        rotate: list('rotate', 0),
      },
    });
    const space = element.attributes.get('space');
    const css = style.get('white-space');
    const keep =
      css === undefined
        ? space === undefined
          ? keepSpaces
          : space === 'preserve'
        : /^(?:pre|pre-wrap|break-spaces)$/.test(css);
    const inside = [...ancestors, element];
    for (const child of element.children) {
      if (typeof child === 'string') {
        this.#string(child, style, em, keep);
      } else if (child.name === 'tspan' || child.name === 'a') {
        const own = this.#tools.style(child, style, inside);
        if (own.get('display') !== 'none') this.element(child, own, inside, keep);
      } else if (child.name === 'textpath') {
        this.#tools.skipped('text along a path');
      }
    }
    this.#scopes.pop();
  }

  #at(name: keyof Scope['lists']): number | undefined {
    for (let i = this.#scopes.length - 1; i >= 0; i--) {
      const scope = this.#scopes[i];
      if (!scope) continue;
      const list = scope.lists[name];
      const index = this.#count - scope.start;
      const value = name === 'rotate' ? (list[index] ?? list.at(-1)) : list[index];
      if (value !== undefined) return value;
    }
    return undefined;
  }

  #string(source: string, style: Style, em: number, keep: boolean): void {
    let last: Piece | undefined;
    for (const char of source) {
      const space = /[\t\n\r ]/.test(char);
      if (space && !keep && this.#afterSpace) continue;
      this.#afterSpace = space && !keep;
      const [x, y, dx, dy] = [this.#at('x'), this.#at('y'), this.#at('dx'), this.#at('dy')];
      const rotate = this.#at('rotate') ?? 0;
      this.#count++;
      const moved = x !== undefined || y !== undefined || dx !== undefined || dy !== undefined;
      if (last && !moved && rotate === 0) {
        last.text += space ? ' ' : char;
        continue;
      }
      last = {
        text: space ? ' ' : char,
        style,
        size: em,
        x,
        y,
        dx: dx ?? 0,
        dy: dy ?? 0,
        rotate,
        shift: shiftOf(style, em),
      };
      this.pieces.push(last);
    }
  }
}

/** The runs of a `<text>` element, in its own coordinates. @internal */
export async function layoutText(
  element: XmlElement,
  style: Style,
  ancestors: readonly XmlElement[],
  tools: TextTools,
): Promise<TextRun[]> {
  const collector = new Collector(tools);
  const keep = ancestors.reduce((value, ancestor) => {
    const space = ancestor.attributes.get('space');
    return space === undefined ? value : space === 'preserve';
  }, false);
  collector.element(element, style, ancestors, keep);

  // A given position starts a chunk, which `text-anchor` moves as a whole.
  const chunks: Piece[][] = [];
  for (const piece of collector.pieces) {
    const chunk = chunks.at(-1);
    if (!chunk || piece.x !== undefined || piece.y !== undefined) chunks.push([piece]);
    else chunk.push(piece);
  }

  const runs: TextRun[] = [];
  let x = 0;
  let y = 0;
  const wanted = chunks.length === 1 ? element.attributes.get('textlength') : undefined;
  for (const chunk of chunks) {
    const end = chunk.at(-1);
    if (end && !keep) end.text = end.text.replace(/ $/, '');
    const drawn: { piece: Piece; text: string; font: LoadedFont; width: number }[] = [];
    let total = 0;
    let count = 0;
    for (const piece of chunk) {
      const font = await tools.font(piece.style);
      const text = tools.clean(piece.text, font);
      const letters = Array.from(text).length;
      const spacing = length(piece.style.get('letter-spacing'), 0, piece.size) ?? 0;
      const width = widthOf(font, text) * piece.size + spacing * letters;
      drawn.push({ piece, text, font, width });
      total += width + piece.dx;
      count += letters;
    }
    // `textLength`: spread the letters, or stretch them.
    const target = length(wanted, tools.view.width, emOf(style));
    let extra = 0;
    let stretch = 1;
    if (target !== undefined && target > 0 && total > 0 && count > 0) {
      if (element.attributes.get('lengthadjust') === 'spacingAndGlyphs') stretch = target / total;
      else extra = (target - total) / Math.max(1, count - 1);
      total = target;
    }
    const [first] = chunk;
    x = first?.x ?? x;
    y = first?.y ?? y;
    const anchor = first?.style.get('text-anchor');
    if (anchor === 'middle') x -= total / 2;
    else if (anchor === 'end') x -= total;
    for (const { piece, text, font, width } of drawn) {
      x += piece.dx;
      y += piece.dy;
      const own = (length(piece.style.get('letter-spacing'), 0, piece.size) ?? 0) + extra;
      const full = (width + extra * Array.from(text).length) * stretch;
      if (text !== '' && piece.size > 0) {
        runs.push({
          text,
          style: piece.style,
          font,
          size: piece.size,
          x,
          y: y + piece.shift,
          width: full,
          rotate: piece.rotate,
          spacing: own,
          stretch,
        });
      }
      x += full;
    }
  }
  return runs;
}

/** The box around some runs. @internal */
export function textBounds(runs: readonly TextRun[]): Bounds | undefined {
  return boxOf(
    runs.flatMap(({ x, y, width, size, rotate }) => {
      const angle = (rotate * Math.PI) / 180;
      const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
      const [up, down] = [-0.93 * size, 0.22 * size];
      return [
        [0, up],
        [width, up],
        [0, down],
        [width, down],
      ].map(([px = 0, py = 0]): [number, number] => [
        x + px * cos - py * sin,
        y + px * sin + py * cos,
      ]);
    }),
  );
}
