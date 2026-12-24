/**
 * Shapes of an SVG drawing as paths of lines and curves, with their bounds and directions.
 */
import type { XmlElement } from '../../../runtime/xml.ts';
import { multiply, type Matrix } from '../draw.ts';
import { length } from './style.ts';

/** Move, line, curve and close, in absolute coordinates. @internal */
export type Segment =
  | readonly ['M' | 'L', number, number]
  | readonly ['C', number, number, number, number, number, number]
  | readonly ['Z'];

/** @internal */
export interface Bounds {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** @internal */
export const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

/** A point moved by a matrix. @internal */
export function apply(m: Matrix, x: number, y: number): [number, number] {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

/** `undefined` for a matrix that flattens everything. @internal */
export function invert(m: Matrix): Matrix | undefined {
  const det = m[0] * m[3] - m[1] * m[2];
  if (!Number.isFinite(det) || Math.abs(det) < 1e-12) return undefined;
  const [a, b, c, d] = [m[3] / det, -m[1] / det, -m[2] / det, m[0] / det];
  return [a, b, c, d, -(m[4] * a + m[5] * c), -(m[4] * b + m[5] * d)];
}

/** Arc of an ellipse as curves (SVG 1.1, appendix F.6). */
function arc(
  from: readonly [number, number],
  [rxIn = 0, ryIn = 0, angle = 0, large = 0, sweep = 0, x = 0, y = 0]: readonly number[],
): Segment[] {
  const [x0, y0] = from;
  if (x0 === x && y0 === y) return [];
  let rx = Math.abs(rxIn);
  let ry = Math.abs(ryIn);
  if (rx === 0 || ry === 0) return [['L', x, y]];
  const phi = (angle * Math.PI) / 180;
  const cos = Math.cos(phi);
  const sin = Math.sin(phi);
  const dx = (x0 - x) / 2;
  const dy = (y0 - y) / 2;
  const x1 = cos * dx + sin * dy;
  const y1 = -sin * dx + cos * dy;
  const over = (x1 / rx) ** 2 + (y1 / ry) ** 2;
  if (over > 1) {
    rx *= Math.sqrt(over);
    ry *= Math.sqrt(over);
  }
  const under = (rx * y1) ** 2 + (ry * x1) ** 2;
  const root = Math.sqrt(Math.max(0, ((rx * ry) ** 2 - under) / under));
  const side = (large !== 0) === (sweep !== 0) ? -root : root;
  const cx1 = (side * rx * y1) / ry;
  const cy1 = (-side * ry * x1) / rx;
  const cx = cos * cx1 - sin * cy1 + (x0 + x) / 2;
  const cy = sin * cx1 + cos * cy1 + (y0 + y) / 2;
  const start = Math.atan2((y1 - cy1) / ry, (x1 - cx1) / rx);
  let turn = Math.atan2((-y1 - cy1) / ry, (-x1 - cx1) / rx) - start;
  if (sweep === 0 && turn > 0) turn -= 2 * Math.PI;
  if (sweep !== 0 && turn < 0) turn += 2 * Math.PI;
  const count = Math.max(1, Math.ceil(Math.abs(turn) / (Math.PI / 2) - 1e-9));
  const step = turn / count;
  const k = (4 / 3) * Math.tan(step / 4);
  const at = (px: number, py: number): [number, number] => [
    cos * rx * px - sin * ry * py + cx,
    sin * rx * px + cos * ry * py + cy,
  ];
  return Array.from({ length: count }, (_, i): Segment => {
    const a = start + i * step;
    const b = a + step;
    const end = i === count - 1 ? ([x, y] as const) : at(Math.cos(b), Math.sin(b));
    return [
      'C',
      ...at(Math.cos(a) - k * Math.sin(a), Math.sin(a) + k * Math.cos(a)),
      ...at(Math.cos(b) + k * Math.sin(b), Math.sin(b) - k * Math.cos(b)),
      ...end,
    ];
  });
}

const COUNTS: Readonly<Record<string, number>> = {
  M: 2,
  L: 2,
  H: 1,
  V: 1,
  C: 6,
  S: 4,
  Q: 4,
  T: 2,
  A: 7,
  Z: 0,
};

/** The segments of a `d` attribute, up to its first mistake as the specification asks. @internal */
export function parsePath(d: string): Segment[] {
  const out: Segment[] = [];
  const number = /[\s,]*([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)/iy;
  const flag = /[\s,]*([01])/y;
  const letter = /[\s,]*([a-z])/iy;
  let at = 0;
  const read = (pattern: RegExp): string | undefined => {
    pattern.lastIndex = at;
    const match = pattern.exec(d);
    if (match) at = pattern.lastIndex;
    return match?.[1];
  };
  let x = 0;
  let y = 0;
  let startX = 0;
  let startY = 0;
  /** Last control point, which `S` and `T` mirror. */
  let control: { kind: 'C' | 'Q'; x: number; y: number } | undefined;
  const curve = (x1: number, y1: number, x2: number, y2: number, ex: number, ey: number): void => {
    out.push(['C', x1, y1, x2, y2, ex, ey]);
    x = ex;
    y = ey;
  };
  for (;;) {
    const command = read(letter);
    if (command === undefined) return out;
    let kind = command.toUpperCase();
    const count = COUNTS[kind];
    if (count === undefined || (out.length === 0 && kind !== 'M')) return out;
    const relative = command !== kind;
    if (kind === 'Z') {
      out.push(['Z']);
      x = startX;
      y = startY;
      control = undefined;
      continue;
    }
    for (let first = true; ; first = false) {
      const values: number[] = [];
      while (values.length < count) {
        const isFlag = kind === 'A' && (values.length === 3 || values.length === 4);
        const value = read(isFlag ? flag : number);
        if (value === undefined) break;
        values.push(Number(value));
      }
      if (values.length < count) {
        if (first || values.length > 0) return out;
        break;
      }
      const dx = relative ? x : 0;
      const dy = relative ? y : 0;
      const [a = 0, b = 0, c = 0, e = 0, f = 0, g = 0, h = 0] = values;
      let next: typeof control;
      switch (kind) {
        case 'M':
          x = startX = a + dx;
          y = startY = b + dy;
          out.push(['M', x, y]);
          kind = 'L'; // what follows without a letter is a line
          break;
        case 'L':
          x = a + dx;
          y = b + dy;
          out.push(['L', x, y]);
          break;
        case 'H':
          x = a + dx;
          out.push(['L', x, y]);
          break;
        case 'V':
          y = a + dy;
          out.push(['L', x, y]);
          break;
        case 'C':
          next = { kind: 'C', x: c + dx, y: e + dy };
          curve(a + dx, b + dy, c + dx, e + dy, f + dx, g + dy);
          break;
        case 'S': {
          const mirror = control?.kind === 'C' ? control : { x, y };
          next = { kind: 'C', x: a + dx, y: b + dy };
          curve(2 * x - mirror.x, 2 * y - mirror.y, a + dx, b + dy, c + dx, e + dy);
          break;
        }
        case 'Q':
        case 'T': {
          const mirror = control?.kind === 'Q' ? control : { x, y };
          const [qx, qy] = kind === 'Q' ? [a + dx, b + dy] : [2 * x - mirror.x, 2 * y - mirror.y];
          const [ex, ey] = kind === 'Q' ? [c + dx, e + dy] : [a + dx, b + dy];
          next = { kind: 'Q', x: qx, y: qy };
          curve(
            x + (2 / 3) * (qx - x),
            y + (2 / 3) * (qy - y),
            ex + (2 / 3) * (qx - ex),
            ey + (2 / 3) * (qy - ey),
            ex,
            ey,
          );
          break;
        }
        default:
          out.push(...arc([x, y], [a, b, c, e, f, g + dx, h + dy]));
          x = g + dx;
          y = h + dy;
      }
      control = next;
    }
  }
}

function ellipse(cx: number, cy: number, rx: number, ry: number): Segment[] {
  if (!(rx > 0 && ry > 0)) return [];
  return [
    ['M', cx + rx, cy],
    ...arc([cx + rx, cy], [rx, ry, 0, 0, 1, cx - rx, cy]),
    ...arc([cx - rx, cy], [rx, ry, 0, 0, 1, cx + rx, cy]),
    ['Z'],
  ];
}

/** What percentages are taken of. @internal */
export interface Viewport {
  readonly width: number;
  readonly height: number;
}

/** @internal */
export const SHAPES: ReadonlySet<string> = new Set([
  'path',
  'rect',
  'circle',
  'ellipse',
  'line',
  'polyline',
  'polygon',
]);

/** The outline of a shape element. @internal */
export function shapeSegments(element: XmlElement, view: Viewport, em: number): Segment[] {
  const { attributes } = element;
  const diagonal = Math.hypot(view.width, view.height) / Math.SQRT2;
  const get = (name: string, whole: number): number => length(attributes.get(name), whole, em) ?? 0;
  const wide = (name: string): number => get(name, view.width);
  const high = (name: string): number => get(name, view.height);
  switch (element.name) {
    case 'path':
      return parsePath(attributes.get('d') ?? '');
    case 'circle': {
      const r = get('r', diagonal);
      return ellipse(wide('cx'), high('cy'), r, r);
    }
    case 'ellipse': {
      const rx = length(attributes.get('rx'), view.width, em);
      const ry = length(attributes.get('ry'), view.height, em);
      return ellipse(wide('cx'), high('cy'), rx ?? ry ?? 0, ry ?? rx ?? 0);
    }
    case 'line':
      return [
        ['M', wide('x1'), high('y1')],
        ['L', wide('x2'), high('y2')],
      ];
    case 'polyline':
    case 'polygon': {
      const values = (attributes.get('points') ?? '').match(
        /[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/gi,
      );
      const numbers = (values ?? []).map(Number);
      const out: Segment[] = [];
      for (let i = 0; i + 1 < numbers.length; i += 2) {
        out.push([i === 0 ? 'M' : 'L', numbers[i] ?? 0, numbers[i + 1] ?? 0]);
      }
      if (element.name === 'polygon' && out.length > 0) out.push(['Z']);
      return out;
    }
    case 'rect': {
      const [x, y, w, h] = [wide('x'), high('y'), wide('width'), high('height')];
      if (!(w > 0 && h > 0)) return [];
      const ownX = length(attributes.get('rx'), view.width, em);
      const ownY = length(attributes.get('ry'), view.height, em);
      const rx = Math.min(Math.max(0, ownX ?? ownY ?? 0), w / 2);
      const ry = Math.min(Math.max(0, ownY ?? ownX ?? 0), h / 2);
      if (rx === 0 || ry === 0) {
        return [['M', x, y], ['L', x + w, y], ['L', x + w, y + h], ['L', x, y + h], ['Z']];
      }
      const corner = (fx: number, fy: number, tx: number, ty: number): Segment[] =>
        arc([fx, fy], [rx, ry, 0, 0, 1, tx, ty]);
      return [
        ['M', x + rx, y],
        ['L', x + w - rx, y],
        ...corner(x + w - rx, y, x + w, y + ry),
        ['L', x + w, y + h - ry],
        ...corner(x + w, y + h - ry, x + w - rx, y + h),
        ['L', x + rx, y + h],
        ...corner(x + rx, y + h, x, y + h - ry),
        ['L', x, y + ry],
        ...corner(x, y + ry, x + rx, y),
        ['Z'],
      ];
    }
    default:
      return [];
  }
}

/** @internal */
export function transformed(segments: readonly Segment[], m: Matrix): Segment[] {
  return segments.map((segment): Segment => {
    if (segment[0] === 'Z') return segment;
    if (segment[0] !== 'C') return [segment[0], ...apply(m, segment[1], segment[2])];
    const [, x1, y1, x2, y2, x, y] = segment;
    return ['C', ...apply(m, x1, y1), ...apply(m, x2, y2), ...apply(m, x, y)];
  });
}

/** The box around some points, or `undefined` without any. @internal */
export function boxOf(points: readonly (readonly [number, number])[]): Bounds | undefined {
  if (points.length === 0) return undefined;
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of points) {
    left = Math.min(left, x);
    top = Math.min(top, y);
    right = Math.max(right, x);
    bottom = Math.max(bottom, y);
  }
  return { x: left, y: top, width: right - left, height: bottom - top };
}

/** @internal */
export function corners({ x, y, width, height }: Bounds, m: Matrix): [number, number][] {
  return [
    apply(m, x, y),
    apply(m, x + width, y),
    apply(m, x, y + height),
    apply(m, x + width, y + height),
  ];
}

/** Values of `t` where one coordinate of a curve turns back. */
function extremes(p0: number, p1: number, p2: number, p3: number): number[] {
  const a = -p0 + 3 * p1 - 3 * p2 + p3;
  const b = 2 * (p0 - 2 * p1 + p2);
  const c = p1 - p0;
  if (Math.abs(a) < 1e-9) return Math.abs(b) < 1e-9 ? [] : [-c / b];
  const root = Math.sqrt(b * b - 4 * a * c);
  return Number.isNaN(root) ? [] : [(-b + root) / (2 * a), (-b - root) / (2 * a)];
}

/** The box around the outline, curves included. @internal */
export function boundsOf(segments: readonly Segment[]): Bounds | undefined {
  const points: [number, number][] = [];
  let x = 0;
  let y = 0;
  for (const segment of segments) {
    if (segment[0] === 'Z') continue;
    if (segment[0] === 'C') {
      const [, x1, y1, x2, y2, ex, ey] = segment;
      for (const t of [...extremes(x, x1, x2, ex), ...extremes(y, y1, y2, ey)]) {
        if (!(t > 0 && t < 1)) continue;
        const u = 1 - t;
        const at = (p0: number, p1: number, p2: number, p3: number): number =>
          u ** 3 * p0 + 3 * u * u * t * p1 + 3 * u * t * t * p2 + t ** 3 * p3;
        points.push([at(x, x1, x2, ex), at(y, y1, y2, ey)]);
      }
      [x, y] = [ex, ey];
    } else {
      [x, y] = [segment[1], segment[2]];
    }
    points.push([x, y]);
  }
  return boxOf(points);
}

/** A corner of a path, and the angle a marker takes there, in degrees. @internal */
export interface Vertex {
  readonly x: number;
  readonly y: number;
  readonly angle: number;
}

/** @internal */
export function vertices(segments: readonly Segment[]): Vertex[] {
  interface Point {
    x: number;
    y: number;
    in?: readonly [number, number];
    out?: readonly [number, number];
  }
  const points: Point[] = [];
  let start: Point | undefined;
  const direction = (
    fromX: number,
    fromY: number,
    toX: number,
    toY: number,
  ): readonly [number, number] | undefined => {
    const size = Math.hypot(toX - fromX, toY - fromY);
    return size < 1e-9 ? undefined : [(toX - fromX) / size, (toY - fromY) / size];
  };
  const link = (
    from: Point,
    to: Point,
    out: readonly [number, number] | undefined,
    into: readonly [number, number] | undefined,
  ): void => {
    if (out) from.out = out;
    if (into) to.in = into;
  };
  for (const segment of segments) {
    const last = points.at(-1);
    if (segment[0] === 'M' || !last) {
      if (segment[0] === 'Z') continue;
      start = { x: segment[1] ?? 0, y: segment[2] ?? 0 };
      points.push(start);
    } else if (segment[0] === 'Z') {
      if (!start) continue;
      const end: Point = { x: start.x, y: start.y };
      const along = direction(last.x, last.y, end.x, end.y);
      link(last, end, along, along ?? last.in);
      if (start.out) end.out = start.out;
      if (end.in) start.in = end.in;
      points.push(end);
    } else if (segment[0] !== 'C') {
      const end: Point = { x: segment[1], y: segment[2] };
      const along = direction(last.x, last.y, end.x, end.y);
      link(last, end, along, along);
      points.push(end);
    } else {
      const [, x1, y1, x2, y2, x, y] = segment;
      const end: Point = { x, y };
      link(
        last,
        end,
        direction(last.x, last.y, x1, y1) ??
          direction(last.x, last.y, x2, y2) ??
          direction(last.x, last.y, x, y),
        direction(x2, y2, x, y) ?? direction(x1, y1, x, y) ?? direction(last.x, last.y, x, y),
      );
      points.push(end);
    }
  }
  return points.map((point) => {
    const a = point.in ?? point.out ?? [1, 0];
    const b = point.out ?? point.in ?? [1, 0];
    const sum = [a[0] + b[0], a[1] + b[1]] as const;
    const [dx, dy] = Math.hypot(...sum) < 1e-9 ? a : sum;
    return { x: point.x, y: point.y, angle: (Math.atan2(dy, dx) * 180) / Math.PI };
  });
}

/** A `transform` attribute: the matrix from the element's coordinates to its parent's. @internal */
export function parseTransform(value: string | undefined): Matrix {
  let out = IDENTITY;
  for (const [, name = '', list = ''] of (value ?? '').matchAll(/([a-z]+)\s*\(([^)]*)\)/gi)) {
    const v = (list.match(/[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/gi) ?? []).map(Number);
    const [a = 0, b = 0, c = 0, d = 0, e = 0, f = 0] = v;
    const radians = (a * Math.PI) / 180;
    let m: Matrix;
    switch (name.toLowerCase()) {
      case 'matrix':
        if (v.length < 6) return out;
        m = [a, b, c, d, e, f];
        break;
      case 'translate':
        m = [1, 0, 0, 1, a, b];
        break;
      case 'scale':
        m = [a, 0, 0, v.length > 1 ? b : a, 0, 0];
        break;
      case 'rotate': {
        const [cos, sin] = [Math.cos(radians), Math.sin(radians)];
        m = [cos, sin, -sin, cos, b - cos * b + sin * c, c - sin * b - cos * c];
        break;
      }
      case 'skewx':
        m = [1, 0, Math.tan(radians), 1, 0, 0];
        break;
      case 'skewy':
        m = [1, Math.tan(radians), 0, 1, 0, 0];
        break;
      default:
        return out;
    }
    out = multiply(m, out);
  }
  return out;
}

/** A `viewBox` attribute. @internal */
export function parseViewBox(value: string | undefined): Bounds | undefined {
  const [x, y, width, height] = (value ?? '')
    .trim()
    .split(/[\s,]+/)
    .map(Number);
  if (x === undefined || y === undefined || width === undefined || height === undefined) {
    return undefined;
  }
  return [x, y, width, height].every(Number.isFinite) && width > 0 && height > 0
    ? { x, y, width, height }
    : undefined;
}

/** Fits a box into another one, as `preserveAspectRatio` says. @internal */
export function fitBox(from: Bounds, to: Bounds, ratio: string | undefined): Matrix {
  let sx = to.width / from.width;
  let sy = to.height / from.height;
  const text = ratio ?? '';
  let [x, y] = [to.x, to.y];
  if (!/\bnone\b/.test(text)) {
    const scale = /\bslice\b/.test(text) ? Math.max(sx, sy) : Math.min(sx, sy);
    sx = sy = scale;
    const place = (word: string): number => (word === 'min' ? 0 : word === 'max' ? 1 : 0.5);
    const align = /x(min|mid|max)y(min|mid|max)/i.exec(text);
    x += (to.width - from.width * scale) * place((align?.[1] ?? 'mid').toLowerCase());
    y += (to.height - from.height * scale) * place((align?.[2] ?? 'mid').toLowerCase());
  }
  return [sx, 0, 0, sy, x - from.x * sx, y - from.y * sy];
}
