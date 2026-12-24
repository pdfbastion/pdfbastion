/**
 * Draws an SVG document as PDF operators: paths stay paths and texts stay texts. What the PDF
 * cannot hold as such (filters, HTML) is left out, and reported.
 */
import type { PDFDocument, PDFRef } from '@cantoo/pdf-lib';

import { PdfBastionError } from '../../../errors.ts';
import { elements, textContent, type XmlElement } from '../../../runtime/xml.ts';
import { type LoadedFont, type Matrix, multiply } from '../draw.ts';
import { type EmbeddedImage, orientationMatrix } from '../images.ts';
import { type Gradient, normalStops, shading, type Stop } from './gradient.ts';
import {
  type Bounds,
  boundsOf,
  boxOf,
  corners,
  fitBox,
  IDENTITY,
  invert,
  parseTransform,
  parseViewBox,
  type Segment,
  shapeSegments,
  SHAPES,
  transformed,
  vertices,
  type Viewport,
} from './path.ts';
import { color, length, type Rgba, type Style, StyleSheet } from './style.ts';
import { matrixText, num, pathText, rectText, Surface } from './surface.ts';
import { layoutText, textBounds, type TextRun } from './text.ts';

/** Elements drawn at most, those repeated by `<use>`, patterns and markers included. */
const MAX_ELEMENTS = 500_000;
/** References inside references: patterns in markers in symbols… */
const MAX_REFERENCES = 30;

/** What the drawing needs from the document. @internal */
export interface SvgTools {
  readonly pdf: PDFDocument;
  font(style: Style): Promise<LoadedFont>;
  clean(text: string, font: LoadedFont): string;
  /** The image at an address, or `undefined` when it cannot be drawn. */
  image(address: string): Promise<EmbeddedImage | undefined>;
  /** Called now and then; throws to stop. */
  pause(): Promise<void>;
}

/** Where, and with what, an element is drawn. */
interface State {
  readonly to: Surface;
  readonly style: Style;
  /** From the root to the parent: selectors look at them. */
  readonly ancestors: readonly XmlElement[];
  /** What percentages are taken of. */
  readonly view: Viewport;
  /** What can be seen, in the coordinates the surface starts with. */
  readonly area: Bounds;
  /** Pixels of the drawing per unit. */
  readonly scale: number;
  /** Opacity given to the only paint of a shape, without a group. */
  readonly alpha: number;
  /** Only the outline counts: everything is painted white. */
  readonly outline: boolean;
}

interface Paint {
  /** Sets the color. */
  readonly text: string;
  readonly alpha: number;
  /** Sets the mask of a gradient that is transparent in places. */
  readonly mask?: string;
}

interface Known {
  readonly element: XmlElement;
  readonly ancestors: readonly XmlElement[];
}

interface Mask {
  readonly form: PDFRef;
  /** The mask is the opacity of what is drawn, not its light. */
  readonly alpha?: boolean;
}

const NOT_DRAWN = new Set([
  'defs',
  'symbol',
  'clippath',
  'mask',
  'marker',
  'pattern',
  'lineargradient',
  'radialgradient',
  'filter',
  'style',
  'script',
  'title',
  'desc',
  'metadata',
]);
const BLEND =
  /^(?:multiply|screen|overlay|darken|lighten|color-dodge|color-burn|hard-light|soft-light|difference|exclusion|hue|saturation|color|luminosity)$/;

const alphaOf = (value: string | undefined): number => {
  if (value === undefined) return 1;
  const number = value.trim().endsWith('%') ? parseFloat(value) / 100 : parseFloat(value);
  return Number.isNaN(number) ? 1 : Math.min(1, Math.max(0, number));
};
const emOf = (style: Style): number => Number(style.get('font-size') ?? 16);
const isAuto = (value: string | undefined): boolean => value === undefined || value === 'auto';
/** The identifier in `url(#id)`. */
const target = (value: string | undefined): string | undefined =>
  /^url\(\s*["']?#([^"')]+)["']?\s*\)/.exec(value ?? '')?.[1];
const hidden = (style: Style): boolean =>
  /^(?:hidden|collapse)$/.test(style.get('visibility') ?? '');

function overlap(a: Bounds, b: Bounds): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

/** @internal */
export class SvgRenderer {
  /** What was left out, in words. */
  readonly skipped: Set<string> = new Set();
  readonly #tools: SvgTools;
  readonly #root: XmlElement;
  readonly #sheet = new StyleSheet();
  readonly #ids = new Map<string, Known>();
  readonly #states = new Map<string, PDFRef>();
  /** Definitions being drawn, which must not draw themselves. */
  readonly #active: XmlElement[] = [];
  #count = 0;

  constructor(root: XmlElement, tools: SvgTools) {
    this.#root = root;
    this.#tools = tools;
    this.#index(root, []);
    this.#sheet.sort();
    if (this.#sheet.incomplete) this.skipped.add('some CSS rules');
  }

  /** Size of the drawing, in pixels. */
  get size(): Viewport {
    const { attributes } = this.#root;
    const box = parseViewBox(attributes.get('viewbox'));
    const read = (name: string): number | undefined => {
      const value = attributes.get(name);
      const size = value?.includes('%') === true ? undefined : length(value);
      return size !== undefined && size > 0 ? size : undefined;
    };
    const [width, height] = [read('width'), read('height')];
    if (box) {
      const ratio = box.width / box.height;
      if (width === undefined && height === undefined) return box;
      return {
        width: width ?? (height ?? 0) * ratio,
        height: height ?? (width ?? 0) / ratio,
      };
    }
    return { width: width ?? 300, height: height ?? 150 };
  }

  /** Draw everything on a surface whose coordinates are the pixels of the drawing, y down. */
  async draw(to: Surface, area: Bounds): Promise<void> {
    const { width, height } = this.size;
    await this.#svg(
      this.#root,
      {
        to,
        style: new Map(),
        ancestors: [],
        view: { width, height },
        area,
        scale: 1,
        alpha: 1,
        outline: false,
      },
      { x: 0, y: 0, width, height },
    );
  }

  #index(element: XmlElement, ancestors: readonly XmlElement[]): void {
    const id = element.attributes.get('id');
    if (id !== undefined && !this.#ids.has(id)) this.#ids.set(id, { element, ancestors });
    if (element.name === 'style') this.#sheet.add(textContent(element));
    const inside = [...ancestors, element];
    for (const child of elements(element)) this.#index(child, inside);
  }

  /** The style of an element where it is defined, not where it is used. */
  #styleAt({ element, ancestors }: Known): Style {
    let style: Style = new Map();
    const chain = [...ancestors, element];
    for (const [i, one] of chain.entries())
      style = this.#sheet.style(one, style, chain.slice(0, i));
    return style;
  }

  async #step(): Promise<void> {
    this.#count++;
    if (this.#count > MAX_ELEMENTS) {
      throw new PdfBastionError(
        'LIMIT_EXCEEDED',
        `The SVG draws more than ${MAX_ELEMENTS} elements, those it repeats included.`,
        { details: { limit: 'elements', max: MAX_ELEMENTS } },
      );
    }
    if (this.#count % 500 === 0) await this.#tools.pause();
  }

  /** Run with a definition, unless it is already being drawn. */
  async #with<T>(element: XmlElement, run: () => Promise<T>): Promise<T | undefined> {
    if (this.#active.includes(element) || this.#active.length >= MAX_REFERENCES) return undefined;
    this.#active.push(element);
    try {
      return await run();
    } finally {
      this.#active.pop();
    }
  }

  // ─── elements ────────────────────────────────────────────────────────────────────────────

  #drawable(element: XmlElement): boolean {
    if (element.prefix !== '' && element.prefix !== this.#root.prefix) return false;
    return !NOT_DRAWN.has(element.name);
  }

  async #children(element: XmlElement, state: State): Promise<void> {
    for (const child of elements(element)) await this.#element(child, state);
  }

  async #element(element: XmlElement, state: State): Promise<void> {
    if (!this.#drawable(element)) return;
    await this.#step();
    const style = this.#sheet.style(element, state.style, state.ancestors);
    if (style.get('display') === 'none') return;
    const { to } = state;
    const transform = this.#transform(element, style);
    const local: State = {
      ...state,
      style,
      scale:
        state.scale *
        Math.sqrt(Math.abs(transform[0] * transform[3] - transform[1] * transform[2])),
    };
    to.save();
    to.transform(transform);
    if (invert(to.matrix)) await this.#composed(element, local);
    to.restore();
  }

  #transform(element: XmlElement, style: Style): Matrix {
    return parseTransform(style.get('transform') ?? element.attributes.get('transform'));
  }

  /** Clip, mask, opacity and blend mode, then the element. */
  async #composed(element: XmlElement, state: State): Promise<void> {
    const { style, outline } = state;
    const masks: Mask[] = [];
    const clip = style.get('clip-path');
    if (clip !== undefined && clip !== 'none') {
      const visible = await this.#clip(clip, element, state, masks);
      if (!visible) return;
    }
    if (outline) {
      if (masks.length === 0) await this.#content(element, state);
      else await this.#group(element, state, masks, 1, undefined);
      return;
    }
    const mask = style.get('mask');
    if (mask !== undefined && mask !== 'none') {
      const form = await this.#mask(mask, element, state);
      if (form === 'nothing') return;
      if (form) masks.push(form);
    }
    const filter = style.get('filter');
    if (filter !== undefined && filter !== 'none') this.skipped.add('filter effects');
    const opacity = alphaOf(style.get('opacity'));
    if (opacity === 0) return;
    const blend = style.get('mix-blend-mode');
    const mode = blend !== undefined && BLEND.test(blend) ? blend : undefined;
    if (masks.length === 0 && mode === undefined) {
      if (opacity === 1) return this.#content(element, state);
      if (this.#onePaint(element, style)) {
        return this.#content(element, { ...state, alpha: opacity });
      }
    }
    await this.#group(element, state, masks, opacity, mode);
  }

  /** Whether nothing of the element can overlap itself: its opacity is then that of its paint. */
  #onePaint(element: XmlElement, style: Style): boolean {
    if (element.name === 'image') return true;
    if (!SHAPES.has(element.name)) return false;
    if (['start', 'mid', 'end'].some((at) => target(style.get(`marker-${at}`)) !== undefined)) {
      return false;
    }
    return style.get('fill') === 'none' || (style.get('stroke') ?? 'none') === 'none';
  }

  /**
   * Draws in a group of its own. Its form holds the coordinates its surface starts with, as masks
   * do: macOS and iOS place the gradients of a form from there, whatever the scale around it.
   */
  async #group(
    element: XmlElement,
    state: State,
    masks: readonly Mask[],
    opacity: number,
    mode: string | undefined,
  ): Promise<void> {
    const { to, area } = state;
    const inside = new Surface(this.#tools.pdf);
    inside.transform(to.matrix);
    await this.#content(element, { ...state, to: inside, alpha: 1 });
    let form = inside.form(area);
    // One graphics state holds one mask: the others need a group each.
    for (const mask of masks.slice(1)) {
      const outer = new Surface(this.#tools.pdf);
      outer.push(`${this.#maskState(outer, mask)} gs ${outer.name('XObject', form)} Do`);
      form = outer.form(area);
    }
    const [first] = masks;
    if (opacity < 1 || mode !== undefined) {
      to.push(`${this.#opacityState(to, opacity, opacity, mode)} gs`);
    }
    to.push(`${matrixText(invert(to.matrix) ?? IDENTITY)} cm`);
    if (first) to.push(`${this.#maskState(to, first)} gs`);
    to.push(`${to.name('XObject', form)} Do`);
  }

  async #content(element: XmlElement, state: State): Promise<void> {
    const inside: State = { ...state, ancestors: [...state.ancestors, element] };
    if (SHAPES.has(element.name)) return this.#shape(element, state);
    switch (element.name) {
      case 'g':
      case 'a':
        return this.#children(element, inside);
      case 'svg':
        return this.#svg(element, state, this.#box(element, state));
      case 'switch': {
        const child = this.#chosen(element);
        if (child) await this.#element(child, inside);
        return;
      }
      case 'use':
        return this.#use(element, state);
      case 'text':
        return this.#text(element, state);
      case 'image':
        return this.#image(element, state);
      case 'foreignobject':
        this.skipped.add('HTML (foreignObject)');
        return;
      default:
    }
  }

  /** Of the versions in a `<switch>`, the first that can be drawn. */
  #chosen(element: XmlElement): XmlElement | undefined {
    const options = elements(element).filter(
      (child) => this.#drawable(child) && !child.attributes.has('systemlanguage'),
    );
    return (
      options.find((child) => child.name !== 'foreignobject') ??
      options[0] ??
      elements(element).find((child) => this.#drawable(child))
    );
  }

  /** `x`, `y`, `width` and `height`, by default the whole viewport. */
  #box(element: XmlElement, { view, style }: State): Bounds {
    const em = emOf(style);
    const get = (name: string, whole: number): number | undefined =>
      length(element.attributes.get(name), whole, em);
    return {
      x: get('x', view.width) ?? 0,
      y: get('y', view.height) ?? 0,
      width: get('width', view.width) ?? view.width,
      height: get('height', view.height) ?? view.height,
    };
  }

  /** An `<svg>` or `<symbol>` in its box. */
  async #svg(element: XmlElement, state: State, box: Bounds): Promise<void> {
    if (!(box.width > 0 && box.height > 0)) return;
    const { to } = state;
    // The root has no parent to give it a style.
    const style = element === this.#root ? this.#sheet.style(element, new Map(), []) : state.style;
    if (style.get('display') === 'none') return;
    to.save();
    if (style.get('overflow') !== 'visible' || element === this.#root) {
      to.push(rectText(box), 'W n');
    }
    const view = parseViewBox(element.attributes.get('viewbox'));
    const fit: Matrix = view
      ? fitBox(view, box, element.attributes.get('preserveaspectratio'))
      : [1, 0, 0, 1, box.x, box.y];
    to.transform(fit);
    await this.#children(element, {
      ...state,
      style,
      ancestors: [...state.ancestors, element],
      view: view ?? { width: box.width, height: box.height },
      scale: state.scale * Math.sqrt(Math.abs(fit[0] * fit[3])),
    });
    to.restore();
  }

  async #use(element: XmlElement, state: State): Promise<void> {
    const known = this.#href(element);
    if (!known) return;
    const { x, y } = this.#box(element, state);
    const { to } = state;
    await this.#with(known.element, async () => {
      to.save();
      to.transform([1, 0, 0, 1, x, y]);
      // Selectors look at where the element is defined, but it takes the style of its `<use>`.
      const inside: State = { ...state, ancestors: known.ancestors };
      if (known.element.name === 'symbol' || known.element.name === 'svg') {
        await this.#step();
        const style = this.#sheet.style(known.element, state.style, known.ancestors);
        const own = this.#box(known.element, state);
        const { width = own.width, height = own.height } = this.#sizeOf(element, state);
        await this.#svg(known.element, { ...inside, style }, { x: own.x, y: own.y, width, height });
      } else {
        await this.#element(known.element, inside);
      }
      to.restore();
    });
  }

  #sizeOf(element: XmlElement, { view, style }: State): { width?: number; height?: number } {
    const width = length(element.attributes.get('width'), view.width, emOf(style));
    const height = length(element.attributes.get('height'), view.height, emOf(style));
    return {
      ...(width === undefined ? {} : { width }),
      ...(height === undefined ? {} : { height }),
    };
  }

  #href(element: XmlElement): Known | undefined {
    const href = element.attributes.get('href')?.trim();
    if (href === undefined || href === '' || href === '#') return undefined;
    if (!href.startsWith('#')) {
      this.skipped.add('parts of other files');
      return undefined;
    }
    return this.#ids.get(href.slice(1));
  }

  // ─── bounds ──────────────────────────────────────────────────────────────────────────────

  /** The box around an element, in its own coordinates, for units that follow it. */
  async #bounds(element: XmlElement, state: State): Promise<Bounds | undefined> {
    await this.#step();
    if (SHAPES.has(element.name)) {
      return boundsOf(shapeSegments(element, state.view, emOf(state.style)));
    }
    if (element.name === 'text') return textBounds(await this.#layout(element, state));
    if (element.name === 'image' || element.name === 'svg' || element.name === 'foreignobject') {
      return this.#box(element, state);
    }
    if (element.name === 'use') {
      const known = this.#href(element);
      if (!known) return undefined;
      const { x, y } = this.#box(element, state);
      if (known.element.name === 'symbol' || known.element.name === 'svg') {
        const { width = state.view.width, height = state.view.height } = this.#sizeOf(
          element,
          state,
        );
        return { x, y, width, height };
      }
      return this.#with(known.element, async () => {
        const inside = { ...state, ancestors: known.ancestors };
        const points = await this.#cornersIn(known.element, inside);
        return boxOf(points.map(([px, py]): [number, number] => [px + x, py + y]));
      });
    }
    const points: [number, number][] = [];
    const inside = { ...state, ancestors: [...state.ancestors, element] };
    const chosen = element.name === 'switch' ? this.#chosen(element) : undefined;
    for (const child of chosen ? [chosen] : elements(element)) {
      points.push(...(await this.#cornersIn(child, inside)));
    }
    return boxOf(points);
  }

  /** The corners of a child's box, in the coordinates of its parent. */
  async #cornersIn(child: XmlElement, state: State): Promise<[number, number][]> {
    if (!this.#drawable(child)) return [];
    const style = this.#sheet.style(child, state.style, state.ancestors);
    if (style.get('display') === 'none') return [];
    const box = await this.#bounds(child, { ...state, style });
    return box ? corners(box, this.#transform(child, style)) : [];
  }

  // ─── clips and masks ─────────────────────────────────────────────────────────────────────

  /** `false` when nothing is left to see. */
  async #clip(value: string, element: XmlElement, state: State, masks: Mask[]): Promise<boolean> {
    const id = target(value);
    if (id === undefined) {
      this.skipped.add('CSS clip shapes');
      return true;
    }
    const known = this.#ids.get(id);
    if (known?.element.name !== 'clippath') return true;
    const done = await this.#with(known.element, async () => {
      const style = this.#styleAt(known);
      let units = this.#transform(known.element, style);
      if (known.element.attributes.get('clippathunits') === 'objectBoundingBox') {
        const box = await this.#bounds(element, state);
        if (!box) return false;
        units = multiply(units, [box.width, 0, 0, box.height, box.x, box.y]);
      }
      const own = style.get('clip-path');
      if (own !== undefined && own !== 'none') {
        if (!(await this.#clip(own, element, state, masks))) return false;
      }
      const inside: State = {
        ...state,
        style,
        ancestors: [...known.ancestors, known.element],
        outline: true,
        alpha: 1,
      };
      const paths = this.#clipPaths(known.element, inside);
      if (paths) {
        const all = paths.flatMap(({ segments }) => transformed(segments, units));
        if (all.length === 0) return false;
        state.to.push(pathText(all), paths[0]?.evenOdd === true ? 'W* n' : 'W n');
        return true;
      }
      const form = await this.#sheetOf(state, units, (to, area) =>
        this.#children(known.element, { ...inside, to, area }),
      );
      if (!form) return false;
      masks.push({ form });
      return true;
    });
    return done ?? true;
  }

  /** The clip as one path, when its shapes are simple and apart from each other. */
  #clipPaths(
    clip: XmlElement,
    state: State,
  ): { segments: Segment[]; evenOdd: boolean }[] | undefined {
    const out: { segments: Segment[]; evenOdd: boolean; box: Bounds }[] = [];
    for (const child of elements(clip)) {
      if (!this.#drawable(child)) continue;
      const style = this.#sheet.style(child, state.style, state.ancestors);
      if (style.get('display') === 'none' || hidden(style)) continue;
      if (!SHAPES.has(child.name) || (style.get('clip-path') ?? 'none') !== 'none')
        return undefined;
      const segments = transformed(
        shapeSegments(child, state.view, emOf(style)),
        this.#transform(child, style),
      );
      const box = boundsOf(segments);
      if (!box) continue;
      const evenOdd = style.get('clip-rule') === 'evenodd';
      if (out.some((other) => other.evenOdd !== evenOdd || overlap(other.box, box))) {
        return undefined;
      }
      out.push({ segments, evenOdd, box });
    }
    return out;
  }

  /** A mask drawn in the coordinates of `state`, moved by `units`. */
  async #sheetOf(
    state: State,
    units: Matrix,
    draw: (to: Surface, area: Bounds) => Promise<void>,
    within?: Bounds,
  ): Promise<PDFRef | undefined> {
    if (!invert(state.to.matrix) || !invert(units)) return undefined;
    const to = new Surface(this.#tools.pdf);
    to.transform(state.to.matrix);
    if (within) to.push(rectText(within), 'W n');
    to.transform(units);
    await draw(to, state.area);
    return to.form(state.area);
  }

  async #mask(
    value: string,
    element: XmlElement,
    state: State,
  ): Promise<Mask | 'nothing' | undefined> {
    const id = target(value);
    const known = id === undefined ? undefined : this.#ids.get(id);
    if (known?.element.name !== 'mask') return undefined;
    return this.#with(known.element, async () => {
      const { attributes } = known.element;
      const style = this.#styleAt(known);
      const followsBox = attributes.get('maskunits') !== 'userSpaceOnUse';
      const contentFollows = attributes.get('maskcontentunits') === 'objectBoundingBox';
      const box = followsBox || contentFollows ? await this.#bounds(element, state) : undefined;
      if ((followsBox || contentFollows) && !box) return 'nothing' as const;
      const { x = 0, y = 0, width = 0, height = 0 } = box ?? {};
      const get = (name: string, fallback: string, whole: number): number =>
        length(attributes.get(name) ?? fallback, whole, emOf(style)) ?? 0;
      const { view } = state;
      const within: Bounds = followsBox
        ? {
            x: x + get('x', '-10%', 1) * width,
            y: y + get('y', '-10%', 1) * height,
            width: get('width', '120%', 1) * width,
            height: get('height', '120%', 1) * height,
          }
        : {
            x: get('x', '-10%', view.width),
            y: get('y', '-10%', view.height),
            width: get('width', '120%', view.width),
            height: get('height', '120%', view.height),
          };
      const units: Matrix = contentFollows ? [width, 0, 0, height, x, y] : IDENTITY;
      const alpha = style.get('mask-type') === 'alpha';
      const form = await this.#sheetOf(
        state,
        units,
        (to, area) =>
          this.#children(known.element, {
            ...state,
            to,
            area,
            style,
            ancestors: [...known.ancestors, known.element],
            alpha: 1,
            outline: false,
          }),
        within,
      );
      return form ? { form, alpha } : ('nothing' as const);
    });
  }

  /** The graphics state of a mask, to set in the coordinates the surface starts with. */
  #maskState(to: Surface, { form, alpha }: Mask): string {
    const { context } = this.#tools.pdf;
    const mask = alpha === true ? { S: 'Alpha' } : { S: 'Luminosity', BC: [0, 0, 0] };
    const state = context.obj({ Type: 'ExtGState', SMask: { Type: 'Mask', G: form, ...mask } });
    return to.name('ExtGState', context.register(state));
  }

  #opacityState(to: Surface, fill: number, stroke: number, mode?: string): string {
    const id = `${num(fill)} ${num(stroke)} ${mode ?? ''}`;
    let ref = this.#states.get(id);
    if (!ref) {
      const { context } = this.#tools.pdf;
      const name = mode?.replace(/(?:^|-)([a-z])/g, (_, letter: string) => letter.toUpperCase());
      ref = context.register(
        context.obj({
          Type: 'ExtGState',
          ca: Number(num(fill)),
          CA: Number(num(stroke)),
          ...(name === undefined ? {} : { BM: name }),
        }),
      );
      this.#states.set(id, ref);
    }
    return to.name('ExtGState', ref);
  }

  // ─── paints ──────────────────────────────────────────────────────────────────────────────

  async #paint(
    property: 'fill' | 'stroke',
    state: State,
    box: Bounds | undefined,
  ): Promise<Paint | undefined> {
    const { style, outline } = state;
    const stroke = property === 'stroke';
    if (outline) return stroke ? undefined : { text: '1 1 1 rg', alpha: 1 };
    let value = (style.get(property) ?? (stroke ? 'none' : 'black')).trim();
    const alpha = alphaOf(style.get(`${property}-opacity`)) * state.alpha;
    if (value === 'none' || alpha === 0) return undefined;
    const id = target(value);
    if (id !== undefined) {
      const known = this.#ids.get(id);
      const paint = known && (await this.#server(known, state, box, stroke));
      if (paint === 'nothing') return undefined;
      if (paint) return { ...paint, alpha: paint.alpha * alpha };
      value = value.replace(/^url\([^)]*\)\s*/, '');
      if (value === '' || value === 'none') return undefined;
    }
    const rgba = this.#color(value, style);
    if (!rgba) return undefined;
    return { text: this.#solid(rgba, stroke), alpha: alpha * rgba[3] };
  }

  #solid([r, g, b]: Rgba, stroke: boolean): string {
    return `${num(r)} ${num(g)} ${num(b)} ${stroke ? 'RG' : 'rg'}`;
  }

  #color(value: string, style: Style): Rgba | undefined {
    const text = value.trim();
    if (/^currentcolor$/i.test(text)) {
      const own = style.get('color') ?? 'black';
      return /^currentcolor$/i.test(own) ? [0, 0, 0, 1] : (color(own) ?? [0, 0, 0, 1]);
    }
    return color(text) ?? (/^context-/.test(text) ? undefined : [0, 0, 0, 1]);
  }

  /** The chain of definitions that a gradient or a pattern takes its settings from. */
  #chain(known: Known): Known[] {
    const chain: Known[] = [];
    let next: Known | undefined = known;
    while (next && !chain.some(({ element }) => element === next?.element)) {
      chain.push(next);
      next = this.#href(next.element);
    }
    return chain;
  }

  async #server(
    known: Known,
    state: State,
    box: Bounds | undefined,
    stroke: boolean,
  ): Promise<Paint | 'nothing' | undefined> {
    const { name } = known.element;
    const chain = this.#chain(known);
    const get = (attribute: string): string | undefined =>
      chain
        .find(({ element }) => element.attributes.has(attribute))
        ?.element.attributes.get(attribute);
    if (name === 'pattern') return this.#pattern(known, chain, get, state, box, stroke);
    if (name !== 'lineargradient' && name !== 'radialgradient') return undefined;

    const { to, view } = state;
    const { pdf } = this.#tools;
    const followsBox = get('gradientunits') !== 'userSpaceOnUse';
    const stops = this.#stops(chain);
    const last = stops.at(-1);
    if (!last) return 'nothing';
    const plain = (rgba: Rgba): Paint => ({ text: this.#solid(rgba, stroke), alpha: rgba[3] });
    if (stops.length === 1) return plain(last.color);
    if (followsBox && !(box && box.width > 0 && box.height > 0)) return 'nothing';
    const whole = followsBox ? { width: 1, height: 1 } : view;
    const coordinate = (attribute: string, fallback: string, size: number): number =>
      length(get(attribute) ?? fallback, size) ?? 0;
    const wide = (attribute: string, fallback: string): number =>
      coordinate(attribute, fallback, whole.width);
    const high = (attribute: string, fallback: string): number =>
      coordinate(attribute, fallback, whole.height);

    let coords: number[];
    if (name === 'lineargradient') {
      coords = [wide('x1', '0%'), high('y1', '0%'), wide('x2', '100%'), high('y2', '0%')];
      if (coords[0] === coords[2] && coords[1] === coords[3]) return plain(last.color);
    } else {
      const diagonal = Math.hypot(whole.width, whole.height) / Math.SQRT2;
      const [cx, cy] = [wide('cx', '50%'), high('cy', '50%')];
      const r = coordinate('r', '50%', diagonal);
      if (!(r > 0)) return plain(last.color);
      let [fx, fy] = [wide('fx', String(cx)), high('fy', String(cy))];
      const away = Math.hypot(fx - cx, fy - cy) / r;
      if (away > 0.999)
        [fx, fy] = [cx + ((fx - cx) * 0.999) / away, cy + ((fy - cy) * 0.999) / away];
      coords = [fx, fy, Math.min(r, Math.max(0, coordinate('fr', '0%', diagonal))), cx, cy, r];
    }
    let units = parseTransform(get('gradienttransform'));
    if (followsBox && box) units = multiply(units, [box.width, 0, 0, box.height, box.x, box.y]);
    const back = invert(units);
    if (!back) return 'nothing';
    const width = stroke ? this.#strokeWidth(state) : 0;
    const drawn = box ?? { x: 0, y: 0, ...view };
    const spread = get('spreadmethod');
    const gradient: Gradient = {
      coords,
      stops,
      spread: spread === 'reflect' || spread === 'repeat' ? spread : 'pad',
      area: corners(
        {
          x: drawn.x - width,
          y: drawn.y - width,
          width: drawn.width + 2 * width,
          height: drawn.height + 2 * width,
        },
        back,
      ),
    };
    const { context } = pdf;
    const pattern = context.register(
      context.obj({
        Type: 'Pattern',
        PatternType: 2,
        Shading: shading(pdf, gradient, false),
        Matrix: [...multiply(units, to.matrix)],
      }),
    );
    const key = to.name('Pattern', pattern);
    const text = stroke ? `/Pattern CS ${key} SCN` : `/Pattern cs ${key} scn`;
    const levels = new Set(stops.map((stop) => stop.color[3]));
    if (levels.size === 1) return { text, alpha: last.color[3] };
    const levelsForm = await this.#sheetOf(state, units, (mask) => {
      mask.push(`${mask.name('Shading', shading(pdf, gradient, true))} sh`);
      return Promise.resolve();
    });
    if (!levelsForm) return 'nothing';
    return {
      text,
      alpha: 1,
      mask: `${matrixText(invert(to.matrix) ?? IDENTITY)} cm ${this.#maskState(to, { form: levelsForm })} gs ${matrixText(to.matrix)} cm`,
    };
  }

  #stops(chain: readonly Known[]): Stop[] {
    for (const known of chain) {
      const found = elements(known.element, 'stop');
      if (found.length === 0) continue;
      const parent = this.#styleAt(known);
      const ancestors = [...known.ancestors, known.element];
      const stops = found.map((stop): Stop => {
        const style = this.#sheet.style(stop, parent, ancestors);
        const [r, g, b, a] = this.#color(style.get('stop-color') ?? 'black', style) ?? [0, 0, 0, 1];
        return {
          offset: length(stop.attributes.get('offset'), 1) ?? 0,
          color: [r, g, b, a * alphaOf(style.get('stop-opacity'))],
        };
      });
      return stops.length === 1 ? stops : normalStops(stops);
    }
    return [];
  }

  async #pattern(
    known: Known,
    chain: readonly Known[],
    get: (attribute: string) => string | undefined,
    state: State,
    box: Bounds | undefined,
    stroke: boolean,
  ): Promise<Paint | 'nothing' | undefined> {
    const source = chain.find(({ element }) => elements(element).length > 0);
    if (!source) return 'nothing';
    const { to, view } = state;
    const followsBox = get('patternunits') !== 'userSpaceOnUse';
    const contentFollows = get('patterncontentunits') === 'objectBoundingBox';
    if ((followsBox || contentFollows) && !(box && box.width > 0 && box.height > 0))
      return 'nothing';
    const {
      x: left,
      y: top,
      width: wide,
      height: high,
    } = box ?? { x: 0, y: 0, width: 0, height: 0 };
    const read = (name: string, whole: number): number => length(get(name), whole) ?? 0;
    const cell: Bounds = followsBox
      ? {
          x: left + read('x', 1) * wide,
          y: top + read('y', 1) * high,
          width: read('width', 1) * wide,
          height: read('height', 1) * high,
        }
      : {
          x: read('x', view.width),
          y: read('y', view.height),
          width: read('width', view.width),
          height: read('height', view.height),
        };
    if (!(cell.width > 0 && cell.height > 0)) return 'nothing';
    const own = parseTransform(get('patterntransform'));
    const matrix = multiply(multiply([1, 0, 0, 1, cell.x, cell.y], own), to.matrix);
    if (!invert(matrix)) return 'nothing';
    const tile = await this.#with(known.element, async () => {
      const surface = new Surface(this.#tools.pdf);
      const inner = parseViewBox(get('viewbox'));
      const area = { x: 0, y: 0, width: cell.width, height: cell.height };
      let scale = 1;
      if (inner) {
        const fit = fitBox(inner, area, get('preserveaspectratio'));
        scale = Math.sqrt(Math.abs(fit[0] * fit[3]));
        surface.transform(fit);
      } else if (contentFollows) {
        surface.transform([wide, 0, 0, high, left - cell.x, top - cell.y]);
        scale = Math.sqrt(wide * high);
      } else {
        surface.transform([1, 0, 0, 1, -cell.x, -cell.y]);
      }
      await this.#children(source.element, {
        ...state,
        to: surface,
        area,
        style: this.#styleAt(source),
        ancestors: [...source.ancestors, source.element],
        view: inner ?? view,
        scale: state.scale * scale,
        alpha: 1,
      });
      return surface.tile(cell.width, cell.height, matrix);
    });
    if (!tile) return 'nothing';
    const key = to.name('Pattern', tile);
    return { text: stroke ? `/Pattern CS ${key} SCN` : `/Pattern cs ${key} scn`, alpha: 1 };
  }

  // ─── shapes ──────────────────────────────────────────────────────────────────────────────

  #strokeWidth({ style, view, scale }: State): number {
    const diagonal = Math.hypot(view.width, view.height) / Math.SQRT2;
    const width = length(style.get('stroke-width') ?? '1', diagonal, emOf(style)) ?? 1;
    const fixed = style.get('vector-effect') === 'non-scaling-stroke' && scale > 0;
    return fixed ? width / scale : width;
  }

  #strokeOptions(state: State): string {
    const { style, view } = state;
    const width = this.#strokeWidth(state);
    const out = [`${num(width, 6)} w`];
    const cap = { round: 1, square: 2 }[style.get('stroke-linecap') ?? ''];
    if (cap !== undefined) out.push(`${cap} J`);
    const join = { round: 1, bevel: 2 }[style.get('stroke-linejoin') ?? ''];
    if (join !== undefined) out.push(`${join} j`);
    out.push(`${num(Math.max(1, length(style.get('stroke-miterlimit')) ?? 4))} M`);
    const dashes = style.get('stroke-dasharray');
    if (dashes !== undefined && dashes !== 'none') {
      const diagonal = Math.hypot(view.width, view.height) / Math.SQRT2;
      const own = length(style.get('stroke-width') ?? '1', diagonal, emOf(style)) ?? 1;
      const factor = own > 0 ? width / own : 1;
      const read = (value: string): number | undefined => length(value, diagonal, emOf(style));
      const list = dashes
        .split(/[\s,]+/)
        .filter((part) => part !== '')
        .map(read);
      const values = list.map((value) => (value ?? -1) * factor);
      if (values.every((value) => value >= 0) && values.some((value) => value > 0)) {
        const total =
          values.reduce((sum, value) => sum + value, 0) * (values.length % 2 === 0 ? 1 : 2);
        const offset = (read(style.get('stroke-dashoffset') ?? '0') ?? 0) * factor;
        const phase = ((offset % total) + total) % total;
        out.push(`[${values.map((value) => num(value)).join(' ')}] ${num(phase)} d`);
      }
    }
    return out.join(' ');
  }

  /** Fill then stroke, or the other way round; `draw` writes what is painted. */
  #painted(
    state: State,
    fill: Paint | undefined,
    stroke: Paint | undefined,
    draw: (kind: 'fill' | 'stroke' | 'both') => string,
  ): void {
    const { to } = state;
    const options = stroke ? this.#strokeOptions(state) : '';
    const one = (kind: 'fill' | 'stroke' | 'both', paints: readonly Paint[]): void => {
      to.push('q');
      const alpha = Math.min(...paints.map((paint) => paint.alpha));
      if (alpha < 1) to.push(`${this.#opacityState(to, alpha, alpha)} gs`);
      for (const { mask } of paints) if (mask !== undefined) to.push(mask);
      if (kind !== 'fill') to.push(options);
      to.push(...paints.map((paint) => paint.text), draw(kind), 'Q');
    };
    const strokeFirst = /^\s*(?:markers\s+)?stroke/.test(state.style.get('paint-order') ?? '');
    // Some readers stroke with a pattern wrongly when they fill at the same time.
    const opaque = (paint: Paint): boolean => paint.alpha >= 1 && !paint.text.includes('Pattern');
    if (fill && stroke && !strokeFirst && opaque(fill) && opaque(stroke)) {
      one('both', [fill, stroke]);
      return;
    }
    if (stroke && strokeFirst) one('stroke', [stroke]);
    if (fill) one('fill', [fill]);
    if (stroke && !strokeFirst) one('stroke', [stroke]);
  }

  async #shape(element: XmlElement, state: State): Promise<void> {
    const { style, view, outline } = state;
    if (hidden(style)) return;
    const segments = shapeSegments(element, view, emOf(style));
    if (segments.length === 0) return;
    const box = boundsOf(segments);
    const fill = element.name === 'line' ? undefined : await this.#paint('fill', state, box);
    const stroke =
      this.#strokeWidth(state) > 0 ? await this.#paint('stroke', state, box) : undefined;
    const evenOdd = style.get(outline ? 'clip-rule' : 'fill-rule') === 'evenodd' ? '*' : '';
    if (fill || stroke) {
      const path = pathText(segments);
      this.#painted(state, fill, stroke, (kind) => {
        const paint = kind === 'fill' ? `f${evenOdd}` : kind === 'stroke' ? 'S' : `B${evenOdd}`;
        return `${path}\n${paint}`;
      });
    }
    if (!outline && /^(?:path|line|polyline|polygon)$/.test(element.name)) {
      await this.#markers(segments, state);
    }
  }

  async #markers(segments: readonly Segment[], state: State): Promise<void> {
    const { style } = state;
    const ids = (['start', 'mid', 'end'] as const).map((at) => target(style.get(`marker-${at}`)));
    if (ids.every((id) => id === undefined)) return;
    const points = vertices(segments);
    for (const [i, point] of points.entries()) {
      const places = [
        i === 0 ? 0 : undefined,
        i > 0 && i < points.length - 1 ? 1 : undefined,
        i === points.length - 1 ? 2 : undefined,
      ];
      for (const place of places) {
        const id = place === undefined ? undefined : ids[place];
        const known = id === undefined ? undefined : this.#ids.get(id);
        if (known?.element.name === 'marker') await this.#marker(known, point, place === 0, state);
      }
    }
  }

  async #marker(
    known: Known,
    { x, y, angle }: { readonly x: number; readonly y: number; readonly angle: number },
    start: boolean,
    state: State,
  ): Promise<void> {
    await this.#with(known.element, async () => {
      await this.#step();
      const { attributes } = known.element;
      const { to } = state;
      const get = (name: string, fallback: number): number =>
        length(attributes.get(name)) ?? fallback;
      const [width, height] = [get('markerwidth', 3), get('markerheight', 3)];
      const unit =
        attributes.get('markerunits') === 'userSpaceOnUse' ? 1 : this.#strokeWidth(state);
      if (!(width > 0 && height > 0 && unit > 0)) return;
      const orient = attributes.get('orient') ?? '0';
      const turn =
        orient === 'auto' || (orient === 'auto-start-reverse' && !start)
          ? angle
          : orient === 'auto-start-reverse'
            ? angle + 180
            : parseFloat(orient) || 0;
      const view = parseViewBox(attributes.get('viewbox'));
      const fit = view
        ? fitBox(view, { x: 0, y: 0, width, height }, attributes.get('preserveaspectratio'))
        : IDENTITY;
      const [refX, refY] = [get('refx', 0) * fit[0] + fit[4], get('refy', 0) * fit[3] + fit[5]];
      const style = this.#styleAt(known);
      to.save();
      to.transform([1, 0, 0, 1, x, y]);
      to.transform(parseTransform(`rotate(${num(turn)})`));
      to.transform([unit, 0, 0, unit, -refX * unit, -refY * unit]);
      if (style.get('overflow') !== 'visible' && style.get('overflow') !== 'auto') {
        to.push(rectText({ x: 0, y: 0, width, height }), 'W n');
      }
      to.transform(fit);
      if (invert(to.matrix)) {
        await this.#children(known.element, {
          ...state,
          style,
          ancestors: [...known.ancestors, known.element],
          view: view ?? { width, height },
          scale: state.scale * unit * Math.sqrt(Math.abs(fit[0] * fit[3])),
          alpha: 1,
        });
      }
      to.restore();
    });
  }

  // ─── texts and images ────────────────────────────────────────────────────────────────────

  #layout(element: XmlElement, state: State): Promise<TextRun[]> {
    return layoutText(element, state.style, state.ancestors, {
      style: (one, parent, ancestors) => this.#sheet.style(one, parent, ancestors),
      font: (style) => this.#tools.font(style),
      clean: (text, font) => this.#tools.clean(text, font),
      skipped: (what) => this.skipped.add(what),
      view: state.view,
    });
  }

  async #text(element: XmlElement, state: State): Promise<void> {
    const { to } = state;
    const runs = await this.#layout(element, state);
    const box = textBounds(runs);
    for (const run of runs) {
      if (hidden(run.style)) continue;
      const own: State = { ...state, style: run.style };
      const fill = await this.#paint('fill', own, box);
      const stroke = this.#strokeWidth(own) > 0 ? await this.#paint('stroke', own, box) : undefined;
      if (!fill && !stroke) continue;
      const { font } = run.font;
      const angle = (run.rotate * Math.PI) / 180;
      const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
      const name = to.name('Font', font.ref);
      const setup = [
        `${name} ${num(run.size)} Tf`,
        ...(run.spacing === 0 ? [] : [`${num(run.spacing)} Tc`]),
        ...(run.stretch === 1 ? [] : [`${num(run.stretch * 100)} Tz`]),
        // The letters stand up in a drawing whose y goes down.
        `${[cos, sin, sin, -cos, run.x, run.y].map((value) => num(value, 5)).join(' ')} Tm`,
        `${font.encodeText(run.text).toString()} Tj`,
      ].join(' ');
      this.#painted(own, fill, stroke, (kind) => {
        const mode = kind === 'fill' ? 0 : kind === 'stroke' ? 1 : 2;
        return `BT ${mode} Tr ${setup} ET`;
      });
      const lines = run.style.get('text-decoration') ?? '';
      if (!fill || run.rotate !== 0) continue;
      for (const [word, at] of [
        ['underline', 0.1],
        ['line-through', -0.28],
        ['overline', -0.85],
      ] as const) {
        if (!lines.includes(word)) continue;
        const bar = {
          x: run.x,
          y: run.y + at * run.size,
          width: run.width,
          height: run.size * 0.06,
        };
        this.#painted(own, fill, undefined, () => `${rectText(bar)} f`);
      }
    }
  }

  async #image(element: XmlElement, state: State): Promise<void> {
    const { to, style, outline } = state;
    const address = element.attributes.get('href')?.trim() ?? '';
    if (address === '' || outline || hidden(style)) return;
    const embedded = await this.#tools.image(address);
    if (!embedded) return;
    const { image, orientation, width, height } = embedded;
    const { x, y } = this.#box(element, state);
    const given = this.#sizeOf(element, state);
    const auto = (name: string): boolean => isAuto(element.attributes.get(name));
    let wide = auto('width') ? undefined : given.width;
    let high = auto('height') ? undefined : given.height;
    wide ??= high === undefined ? width : (high * width) / height;
    high ??= (wide * height) / width;
    if (!(wide > 0 && high > 0)) return;
    const box = { x, y, width: wide, height: high };
    const fit = fitBox(
      { x: 0, y: 0, width, height },
      box,
      element.attributes.get('preserveaspectratio'),
    );
    to.save();
    to.push(rectText(box), 'W n');
    if (state.alpha < 1) to.push(`${this.#opacityState(to, state.alpha, state.alpha)} gs`);
    to.transform(fit);
    // Images are stored with y up.
    to.transform(
      multiply(orientationMatrix(orientation, 0, 0, width, height), [1, 0, 0, -1, 0, height]),
    );
    to.push(`${to.name('XObject', image.ref)} Do`);
    to.restore();
  }
}
