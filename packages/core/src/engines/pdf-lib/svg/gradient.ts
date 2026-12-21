/** Linear and radial gradients of an SVG drawing, as PDF shadings. */
import type { PDFDocument, PDFRef } from '@cantoo/pdf-lib';

import type { Rgba } from './style.ts';

/** @internal */
export interface Stop {
  readonly offset: number;
  readonly color: Rgba;
}

/** @internal */
export interface Gradient {
  /** `x1 y1 x2 y2`, or `x1 y1 r1 x2 y2 r2`: where the first and last stops are. */
  readonly coords: readonly number[];
  readonly stops: readonly Stop[];
  readonly spread: 'pad' | 'reflect' | 'repeat';
  /** Some points of the area to cover, in the coordinates of the gradient. */
  readonly area: readonly (readonly [number, number])[];
}

/** More turns than this look like one color. */
const MAX_TURNS = 200;

/** Offsets from 0 to 1, in order, with a stop at both ends. @internal */
export function normalStops(stops: readonly Stop[]): Stop[] {
  let last = 0;
  const out = stops.map(({ offset, color }) => {
    last = Math.max(last, Math.min(1, Math.max(0, offset)));
    return { offset: last, color };
  });
  const [first] = out;
  const end = out.at(-1);
  if (!first || !end) return [];
  if (first.offset > 0) out.unshift({ offset: 0, color: first.color });
  if (end.offset < 1) out.push({ offset: 1, color: end.color });
  return out;
}

/** How many times the gradient runs before and after itself to cover the area. */
function turns({ coords, spread, area }: Gradient): readonly [number, number] {
  if (spread === 'pad') return [0, 1];
  let from = 0;
  let to = 1;
  if (coords.length === 4) {
    const [x1 = 0, y1 = 0, x2 = 0, y2 = 0] = coords;
    const [dx, dy] = [x2 - x1, y2 - y1];
    for (const [x, y] of area) {
      const t = ((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy);
      from = Math.min(from, Math.floor(t));
      to = Math.max(to, Math.ceil(t));
    }
  } else {
    const [fx = 0, fy = 0, , cx = 0, cy = 0, r = 1] = coords;
    // The circle number n is n times larger: the slowest side is the one the focus is close to.
    const reach = Math.max(r - Math.hypot(cx - fx, cy - fy), r / 20);
    for (const [x, y] of area) to = Math.max(to, Math.ceil(Math.hypot(x - fx, y - fy) / reach));
  }
  return [Math.max(from, -MAX_TURNS), Math.min(to, MAX_TURNS)];
}

/**
 * The shading of a gradient; with `alpha`, its opacity as gray levels, for a soft mask.
 *
 * @internal
 */
export function shading(pdf: PDFDocument, gradient: Gradient, alpha: boolean): PDFRef {
  const { context } = pdf;
  const { coords, spread } = gradient;
  const own = normalStops(gradient.stops);
  const [from, to] = turns(gradient);
  const stops: Stop[] = [];
  for (let turn = from; turn < to; turn++) {
    const back = spread === 'reflect' && turn % 2 !== 0;
    for (const { offset, color } of back ? [...own].reverse() : own) {
      stops.push({ offset: (turn - from + (back ? 1 - offset : offset)) / (to - from), color });
    }
  }
  const components = ([r, g, b, a]: Rgba): number[] => (alpha ? [a] : [r, g, b]);
  const functions: object[] = [];
  const bounds: number[] = [];
  let end = 0;
  for (let i = 1; i < stops.length; i++) {
    const a = stops[i - 1];
    const b = stops[i];
    if (!a || !b || b.offset - a.offset < 1e-7) continue;
    if (functions.length > 0) bounds.push(end);
    functions.push({
      FunctionType: 2,
      Domain: [0, 1],
      C0: components(a.color),
      C1: components(b.color),
      N: 1,
    });
    end = b.offset;
  }
  const half = coords.length / 2;
  const at = (t: number): number[] =>
    coords.slice(0, half).map((start, i) => start + t * ((coords[half + i] ?? 0) - start));
  return context.register(
    context.obj({
      ShadingType: half === 2 ? 2 : 3,
      ColorSpace: alpha ? 'DeviceGray' : 'DeviceRGB',
      Coords: [...at(from), ...at(to)],
      Extend: [true, true],
      Function: context.obj({
        FunctionType: 3,
        Domain: [0, 1],
        Functions: functions.map((one) => context.obj(one as Record<string, number>)),
        Bounds: bounds,
        Encode: functions.flatMap(() => [0, 1]),
      }),
    }),
  );
}
