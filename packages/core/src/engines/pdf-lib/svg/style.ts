/**
 * Styles of an SVG drawing: presentation attributes, `style` attributes and the simple selectors
 * that drawing programs write in `<style>` (`.a`, `#b`, `rect.c`, `g .d`, `g > path`).
 */
import type { XmlElement } from '../../../runtime/xml.ts';

/** The properties of an element, by name. @internal */
export type Style = ReadonlyMap<string, string>;

/** Properties that children take from their parent. */
const INHERITED = new Set([
  'clip-rule',
  'color',
  'dominant-baseline',
  'fill',
  'fill-opacity',
  'fill-rule',
  'font-family',
  'font-size',
  'font-style',
  'font-weight',
  'letter-spacing',
  'marker-end',
  'marker-mid',
  'marker-start',
  'paint-order',
  'stroke',
  'stroke-dasharray',
  'stroke-dashoffset',
  'stroke-linecap',
  'stroke-linejoin',
  'stroke-miterlimit',
  'stroke-opacity',
  'stroke-width',
  'text-anchor',
  'visibility',
  'white-space',
]);

/** Properties that can also be written as attributes. */
const ATTRIBUTES = new Set([
  ...INHERITED,
  'alignment-baseline',
  'baseline-shift',
  'clip-path',
  'display',
  'filter',
  'mask',
  'mask-type',
  'opacity',
  'overflow',
  'stop-color',
  'stop-opacity',
  'text-decoration',
  'vector-effect',
]);

interface Simple {
  readonly tag: string | undefined;
  readonly id: string | undefined;
  readonly classes: readonly string[];
  /** Attributes it must have, with their value when it is given. */
  readonly attributes: readonly (readonly [name: string, value: string | undefined])[];
  /** The selector to its left must match the parent itself, not any ancestor. */
  readonly child: boolean;
}

interface Rule {
  readonly parts: readonly Simple[];
  readonly weight: number;
  readonly order: number;
  readonly declarations: readonly Declaration[];
}

interface Declaration {
  readonly property: string;
  readonly value: string;
  readonly important: boolean;
}

function declarations(text: string): Declaration[] {
  const out: Declaration[] = [];
  // A `;` inside quotes or parentheses, as in a data address, does not end a declaration.
  for (const part of text.match(/(?:"[^"]*"|'[^']*'|\([^)]*\)|[^;"'(]|["'(])+/g) ?? []) {
    const colon = part.indexOf(':');
    if (colon < 0) continue;
    const value = part.slice(colon + 1).trim();
    const important = /\s*!important$/i.test(value);
    out.push({
      property: part.slice(0, colon).trim().toLowerCase(),
      value: important ? value.replace(/\s*!important$/i, '') : value,
      important,
    });
  }
  return out;
}

function selector(text: string): Simple[] | undefined {
  const parts: Simple[] = [];
  let child = false;
  for (const token of text
    .replace(/\s*>\s*/g, ' > ')
    .trim()
    .split(/\s+/)) {
    if (token === '>') {
      if (parts.length === 0) return undefined;
      child = true;
      continue;
    }
    const match =
      /^(\*|:root|[a-z][\w-]*)?((?:[.#][\w-]+|\[[\w:-]+(?:=(?:"[^"]*"|'[^']*'|[^\]"']*))?\])*)$/i.exec(
        token,
      );
    if (!match || token === '') return undefined;
    const names = (match[2] ?? '').match(/[.#][\w-]+(?![^[]*\])/g) ?? [];
    const attributes = [...(match[2] ?? '').matchAll(/\[(?:[\w-]+:)?([\w-]+)(?:=([^\]]*))?\]/g)];
    const tag = match[1]?.toLowerCase();
    parts.push({
      tag: tag === '*' ? undefined : tag === ':root' ? 'svg' : tag,
      attributes: attributes.map(([, name = '', value]) => [
        name.toLowerCase(),
        value?.replace(/^["']|["']$/g, ''),
      ]),
      id: names.find((name) => name.startsWith('#'))?.slice(1),
      classes: names.filter((name) => name.startsWith('.')).map((name) => name.slice(1)),
      child,
    });
    child = false;
  }
  return child || parts.length === 0 ? undefined : parts;
}

/** The rules of the `<style>` elements of a drawing. @internal */
export class StyleSheet {
  readonly #rules: Rule[] = [];
  /** Some rules use selectors or blocks that are not read. */
  incomplete = false;

  add(css: string): void {
    const text = css.replace(/\/\*[\s\S]*?\*\//g, '');
    let at = 0;
    while (at < text.length) {
      const open = text.indexOf('{', at);
      if (open < 0) break;
      const head = text.slice(at, open).trim();
      if (head.startsWith('@')) {
        const end = text.indexOf(';', at);
        if (end >= 0 && end < open) {
          at = end + 1; // `@import`, `@charset`
          continue;
        }
        let depth = 1;
        at = open + 1;
        while (at < text.length && depth > 0) {
          if (text[at] === '{') depth++;
          else if (text[at] === '}') depth--;
          at++;
        }
        if (/^@media\b/i.test(head)) {
          const applies = media(head.slice(6));
          if (applies === undefined) this.incomplete = true;
          if (applies === true) this.add(text.slice(open + 1, depth === 0 ? at - 1 : at));
        } else if (!/^@(?:font-face|(?:-\w+-)?keyframes|page|property)\b/i.test(head)) {
          this.incomplete = true;
        }
        continue;
      }
      const close = text.indexOf('}', open);
      const body = declarations(text.slice(open + 1, close < 0 ? text.length : close));
      for (const one of head.split(',')) {
        const parts = selector(one);
        if (!parts) {
          // Nobody points at a page: these never apply.
          if (!/:(?:hover|focus|active|visited|focus-visible|focus-within)\b/.test(one)) {
            this.incomplete = true;
          }
          continue;
        }
        const weight = parts.reduce(
          (sum, { tag, id, classes, attributes }) =>
            sum +
            (id === undefined ? 0 : 10_000) +
            (classes.length + attributes.length) * 100 +
            (tag === undefined ? 0 : 1),
          0,
        );
        this.#rules.push({ parts, weight, order: this.#rules.length, declarations: body });
      }
      at = close < 0 ? text.length : close + 1;
    }
  }

  /** Must be called once every sheet is added, before `style`. */
  sort(): void {
    this.#rules.sort((a, b) => a.weight - b.weight || a.order - b.order);
  }

  /** The style of an element, from that of its parent. `ancestors` starts at the root. */
  style(element: XmlElement, parent: Style, ancestors: readonly XmlElement[]): Style {
    const style = new Map<string, string>();
    for (const [property, value] of parent) {
      if (INHERITED.has(property) || property.startsWith('--')) style.set(property, value);
    }
    const set = (property: string, value: string): void => {
      if (/^(?:fill|stroke|stop-color|color)$/.test(property) && !isPaint(value)) return;
      if (value === 'inherit') {
        const inherited = parent.get(property);
        if (inherited === undefined) style.delete(property);
        else style.set(property, inherited);
      } else if (property === 'marker') {
        for (const at of ['start', 'mid', 'end']) style.set(`marker-${at}`, value);
      } else if (property === 'font') {
        const font = /^(.*?)([\d.]+(?:px|pt|em|rem|%))(?:\s*\/\s*\S+)?\s+(.+)$/i.exec(value);
        if (!font) return;
        style.set('font-size', font[2] ?? '');
        style.set('font-family', font[3] ?? '');
        style.set('font-style', /italic|oblique/i.exec(font[1] ?? '')?.[0] ?? 'normal');
        style.set('font-weight', /bold|[1-9]00/i.exec(font[1] ?? '')?.[0] ?? 'normal');
      } else {
        style.set(property, value);
      }
    };
    for (const [name, value] of element.attributes) {
      if (ATTRIBUTES.has(name)) set(name, value.trim());
    }
    const important: Declaration[] = [];
    const apply = (list: readonly Declaration[]): void => {
      for (const one of list) {
        if (one.important) important.push(one);
        else set(one.property, one.value);
      }
    };
    for (const rule of this.#rules) {
      if (matches(rule.parts, element, ancestors)) apply(rule.declarations);
    }
    const inline = element.attributes.get('style');
    if (inline !== undefined) apply(declarations(inline));
    for (const { property, value } of important) set(property, value);
    for (const [property, value] of style) {
      if (!value.includes('var(')) continue;
      const known = withVariables(value, style);
      const inherited = INHERITED.has(property) ? parent.get(property) : undefined;
      if (known !== undefined) style.set(property, known);
      else if (inherited !== undefined) style.set(property, inherited);
      else style.delete(property);
    }
    // Sizes in `em` are those of the parent: they are settled here, once.
    const size = style.get('font-size');
    if (size !== undefined && size !== parent.get('font-size')) {
      style.set('font-size', String(fontSize(size, Number(parent.get('font-size') ?? 16))));
    }
    return style;
  }
}

/** A color, or something that gives one. Anything else is ignored, as browsers do. */
function isPaint(value: string): boolean {
  return (
    /^(?:none|inherit|currentcolor|context-fill|context-stroke|url\(.*)$/is.test(value) ||
    value.includes('var(') ||
    color(value) !== undefined
  );
}

/** Puts the variables in a value; `undefined` when one has none. */
function withVariables(value: string, style: Style): string | undefined {
  let text = value;
  for (let i = 0; i < 20; i++) {
    const match = /var\(\s*(--[\w-]+)\s*(?:,((?:[^()]|\([^()]*\))*))?\)/.exec(text);
    if (!match) return text.includes('var(') ? undefined : text;
    const known = style.get(match[1] ?? '') ?? match[2]?.trim();
    if (known === undefined || text.length > 10_000) return undefined;
    text = text.slice(0, match.index) + known + text.slice(match.index + match[0].length);
  }
  return undefined;
}

/**
 * Whether the rules of a `@media` apply to a drawing on paper, in its light version and without
 * movement; `undefined` when it depends on something else.
 */
function media(query: string): boolean | undefined {
  let unknown = false;
  for (const one of query.split(',')) {
    const parts = one
      .trim()
      .toLowerCase()
      .split(/\s+and\s+/);
    const values = parts.map((part): boolean | undefined => {
      const text = part.replace(/^only\s+/, '').replace(/\s+/g, '');
      const not = text.startsWith('not');
      const plain = not ? text.slice(3) : text;
      let value: boolean | undefined;
      if (/^(?:all|screen|print)$/.test(plain)) value = true;
      else if (plain.startsWith('(prefers-color-scheme')) value = plain.includes('light');
      else if (plain.startsWith('(prefers-reduced-motion')) value = !plain.includes('no-pref');
      return value === undefined ? undefined : value !== not;
    });
    if (values.every((value) => value === true)) return true;
    if (!values.includes(false)) unknown = true;
  }
  return unknown ? undefined : false;
}

function matchesOne(part: Simple, element: XmlElement): boolean {
  if (part.tag !== undefined && part.tag !== element.name) return false;
  if (part.id !== undefined && part.id !== element.attributes.get('id')) return false;
  const has = part.attributes.every(([name, value]) => {
    const own = element.attributes.get(name);
    return own !== undefined && (value === undefined || own === value);
  });
  if (!has) return false;
  if (part.classes.length === 0) return true;
  const classes = (element.attributes.get('class') ?? '').split(/\s+/);
  return part.classes.every((name) => classes.includes(name));
}

function matches(
  parts: readonly Simple[],
  element: XmlElement,
  ancestors: readonly XmlElement[],
): boolean {
  const last = parts.at(-1);
  if (!last || !matchesOne(last, element)) return false;
  const rest = parts.slice(0, -1);
  if (rest.length === 0) return true;
  if (last.child) {
    const parent = ancestors.at(-1);
    return parent !== undefined && matches(rest, parent, ancestors.slice(0, -1));
  }
  return ancestors.some((ancestor, i) => matches(rest, ancestor, ancestors.slice(0, i)));
}

const NAMED_SIZES: Readonly<Record<string, number>> = {
  'xx-small': 9,
  'x-small': 10,
  small: 13,
  medium: 16,
  large: 18,
  'x-large': 24,
  'xx-large': 32,
};

function fontSize(value: string, parent: number): number {
  const named = Object.hasOwn(NAMED_SIZES, value) ? NAMED_SIZES[value] : undefined;
  if (named !== undefined) return named;
  if (value === 'smaller') return parent / 1.2;
  if (value === 'larger') return parent * 1.2;
  return length(value, parent, parent) ?? parent;
}

const UNITS: Readonly<Record<string, number>> = {
  '': 1,
  px: 1,
  pt: 4 / 3,
  pc: 16,
  in: 96,
  cm: 96 / 2.54,
  mm: 96 / 25.4,
  q: 96 / 101.6,
  rem: 16,
};

/**
 * A length in pixels. `whole` is what percentages are taken of, `em` the size of the font.
 *
 * @internal
 */
export function length(value: string | undefined, whole = 0, em = 16): number | undefined {
  const match = /^\s*([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)\s*([a-z]*|%)\s*$/i.exec(value ?? '');
  if (!match) return undefined;
  const number = Number(match[1]);
  const unit = (match[2] ?? '').toLowerCase();
  if (unit === '%') return (number / 100) * whole;
  if (unit === 'em') return number * em;
  if (unit === 'ex' || unit === 'ch') return (number * em) / 2;
  const factor = Object.hasOwn(UNITS, unit) ? UNITS[unit] : undefined;
  return factor === undefined ? undefined : number * factor;
}

/** Red, green, blue and opacity, from 0 to 1. @internal */
export type Rgba = readonly [r: number, g: number, b: number, a: number];

/** The color names of CSS, each followed by its value in hexadecimal. */
const NAMES =
  'aliceblue f0f8ff antiquewhite faebd7 aqua 0ff aquamarine 7fffd4 azure f0ffff beige f5f5dc ' +
  'bisque ffe4c4 black 000 blanchedalmond ffebcd blue 00f blueviolet 8a2be2 brown a52a2a ' +
  'burlywood deb887 cadetblue 5f9ea0 chartreuse 7fff00 chocolate d2691e coral ff7f50 ' +
  'cornflowerblue 6495ed cornsilk fff8dc crimson dc143c cyan 0ff darkblue 00008b darkcyan 008b8b ' +
  'darkgoldenrod b8860b darkgray a9a9a9 darkgreen 006400 darkgrey a9a9a9 darkkhaki bdb76b ' +
  'darkmagenta 8b008b darkolivegreen 556b2f darkorange ff8c00 darkorchid 9932cc darkred 8b0000 ' +
  'darksalmon e9967a darkseagreen 8fbc8f darkslateblue 483d8b darkslategray 2f4f4f ' +
  'darkslategrey 2f4f4f darkturquoise 00ced1 darkviolet 9400d3 deeppink ff1493 deepskyblue 00bfff ' +
  'dimgray 696969 dimgrey 696969 dodgerblue 1e90ff firebrick b22222 floralwhite fffaf0 ' +
  'forestgreen 228b22 fuchsia f0f gainsboro dcdcdc ghostwhite f8f8ff gold ffd700 goldenrod daa520 ' +
  'gray 808080 green 008000 greenyellow adff2f grey 808080 honeydew f0fff0 hotpink ff69b4 ' +
  'indianred cd5c5c indigo 4b0082 ivory fffff0 khaki f0e68c lavender e6e6fa lavenderblush fff0f5 ' +
  'lawngreen 7cfc00 lemonchiffon fffacd lightblue add8e6 lightcoral f08080 lightcyan e0ffff ' +
  'lightgoldenrodyellow fafad2 lightgray d3d3d3 lightgreen 90ee90 lightgrey d3d3d3 lightpink ffb6c1 ' +
  'lightsalmon ffa07a lightseagreen 20b2aa lightskyblue 87cefa lightslategray 789 ' +
  'lightslategrey 789 lightsteelblue b0c4de lightyellow ffffe0 lime 0f0 limegreen 32cd32 ' +
  'linen faf0e6 magenta f0f maroon 800000 mediumaquamarine 66cdaa mediumblue 0000cd ' +
  'mediumorchid ba55d3 mediumpurple 9370db mediumseagreen 3cb371 mediumslateblue 7b68ee ' +
  'mediumspringgreen 00fa9a mediumturquoise 48d1cc mediumvioletred c71585 midnightblue 191970 ' +
  'mintcream f5fffa mistyrose ffe4e1 moccasin ffe4b5 navajowhite ffdead navy 000080 oldlace fdf5e6 ' +
  'olive 808000 olivedrab 6b8e23 orange ffa500 orangered ff4500 orchid da70d6 palegoldenrod eee8aa ' +
  'palegreen 98fb98 paleturquoise afeeee palevioletred db7093 papayawhip ffefd5 peachpuff ffdab9 ' +
  'peru cd853f pink ffc0cb plum dda0dd powderblue b0e0e6 purple 800080 rebeccapurple 663399 red f00 ' +
  'rosybrown bc8f8f royalblue 4169e1 saddlebrown 8b4513 salmon fa8072 sandybrown f4a460 ' +
  'seagreen 2e8b57 seashell fff5ee sienna a0522d silver c0c0c0 skyblue 87ceeb slateblue 6a5acd ' +
  'slategray 708090 slategrey 708090 snow fffafa springgreen 00ff7f steelblue 4682b4 tan d2b48c ' +
  'teal 008080 thistle d8bfd8 tomato ff6347 transparent 0000 turquoise 40e0d0 violet ee82ee ' +
  'wheat f5deb3 white fff whitesmoke f5f5f5 yellow ff0 yellowgreen 9acd32';

let named: ReadonlyMap<string, string> | undefined;

const unit = (value: number): number => Math.min(1, Math.max(0, value));

/** The closest sRGB color to one of Display P3. */
function fromP3(r: number, g: number, b: number): [number, number, number] {
  const [lr, lg, lb] = [r, g, b].map((value) =>
    value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4,
  ) as [number, number, number];
  const back = (value: number): number =>
    unit(value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055);
  return [
    back(1.2249 * lr - 0.2247 * lg),
    back(-0.042 * lr + 1.0419 * lg),
    back(-0.0197 * lr - 0.0786 * lg + 1.0979 * lb),
  ];
}

/** A CSS color, or `undefined` when it cannot be read. @internal */
export function color(value: string): Rgba | undefined {
  const text = value.trim().toLowerCase();
  let hex = /^#([0-9a-f]{3,8})$/.exec(text)?.[1];
  if (hex === undefined) {
    named ??= new Map([...NAMES.matchAll(/(\S+) (\S+)/g)].map((m) => [m[1] ?? '', m[2] ?? '']));
    hex = named.get(text);
  }
  if (hex !== undefined) {
    const full = hex.length <= 4 ? hex.replace(/./g, '$&$&') : hex;
    if (full.length !== 6 && full.length !== 8) return undefined;
    const at = (i: number): number => parseInt(full.slice(i, i + 2), 16) / 255;
    return [at(0), at(2), at(4), full.length === 8 ? at(6) : 1];
  }
  const wide = /^color\(\s*(srgb|display-p3)\s+([^)]*)\)$/.exec(text);
  if (wide) {
    const values = (wide[2] ?? '')
      .split(/[\s/]+/)
      .filter((part) => part !== '')
      .map((part) => parseFloat(part) / (part.endsWith('%') ? 100 : 1));
    const [r = NaN, g = NaN, b = NaN, a = 1] = values;
    if ([r, g, b, a].some(Number.isNaN)) return undefined;
    return [...(wide[1] === 'srgb' ? [unit(r), unit(g), unit(b)] : fromP3(r, g, b)), unit(a)] as [
      number,
      number,
      number,
      number,
    ];
  }
  const call = /^(rgba?|hsla?)\(([^)]*)\)$/.exec(text);
  if (!call) return undefined;
  const parts = (call[2] ?? '').split(/[\s,/]+/).filter((part) => part !== '');
  const read = (part: string | undefined, whole: number): number =>
    part?.endsWith('%') === true ? parseFloat(part) / 100 : parseFloat(part ?? '') / whole;
  const alpha = parts[3] === undefined ? 1 : unit(read(parts[3], 1));
  let rgb: number[];
  if (call[1]?.startsWith('rgb') === true) {
    rgb = parts.slice(0, 3).map((part) => unit(read(part, 255)));
  } else {
    const h = (((parseFloat(parts[0] ?? '') % 360) + 360) % 360) / 30;
    const s = unit(read(parts[1], 100));
    const l = unit(read(parts[2], 100));
    const a = s * Math.min(l, 1 - l);
    rgb = [0, 8, 4].map((n) => {
      const k = (n + h) % 12;
      return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    });
  }
  const [r = NaN, g = NaN, b = NaN] = rgb;
  return [r, g, b, alpha].some(Number.isNaN) ? undefined : [r, g, b, alpha];
}
