/**
 * Appearances of the annotations XFDF carries, drawn in the page's own user space (y up), the
 * coordinates XFDF uses.
 */
import {
  appendBezierCurve,
  closePath,
  fill,
  fillAndStroke,
  LineCapStyle,
  LineJoinStyle,
  lineTo,
  moveTo,
  type PDFDocument,
  type PDFOperator,
  type PDFPage,
  popGraphicsState,
  pushGraphicsState,
  setDashPattern,
  setFillingRgbColor,
  setGraphicsState,
  setLineCap,
  setLineJoin,
  setLineWidth,
  setStrokingRgbColor,
  stroke,
} from '@cantoo/pdf-lib';
import type { AnnotationData } from '@pdfbastion/core/internal';
import { AppearanceCanvas, pdfColor, type UserRect } from '@pdfbastion/core/internal/pdf-lib';

type Point = readonly [number, number];

export function pairs(values: readonly number[]): Point[] {
  const out: Point[] = [];
  for (let i = 0; i + 1 < values.length; i += 2) out.push([values[i] ?? 0, values[i + 1] ?? 0]);
  return out;
}

export function bounds(points: readonly Point[], margin = 0): UserRect {
  let [left, bottom, right, top] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of points) {
    left = Math.min(left, x);
    bottom = Math.min(bottom, y);
    right = Math.max(right, x);
    top = Math.max(top, y);
  }
  return {
    left: left - margin,
    bottom: bottom - margin,
    right: right + margin,
    top: top + margin,
  };
}

const rgb = (color: string): [number, number, number] => {
  const { red, green, blue } = pdfColor(color as `#${string}`).color;
  return [red, green, blue];
};

interface Style {
  readonly stroke?: string | undefined;
  readonly fill?: string | undefined;
}

const paint = (style: Style): PDFOperator | undefined =>
  style.stroke !== undefined && style.fill !== undefined
    ? fillAndStroke()
    : style.fill !== undefined
      ? fill()
      : style.stroke !== undefined
        ? stroke()
        : undefined;

function path(points: readonly Point[], closed: boolean): PDFOperator[] {
  const out = points.map(([x, y], i) => (i === 0 ? moveTo(x, y) : lineTo(x, y)));
  if (closed) out.push(closePath());
  return out;
}

/** An ellipse in four Bézier curves. */
function ellipse(x: number, y: number, rx: number, ry: number): PDFOperator[] {
  const k = 0.5523;
  return [
    moveTo(x + rx, y),
    appendBezierCurve(x + rx, y + k * ry, x + k * rx, y + ry, x, y + ry),
    appendBezierCurve(x - k * rx, y + ry, x - rx, y + k * ry, x - rx, y),
    appendBezierCurve(x - rx, y - k * ry, x - k * rx, y - ry, x, y - ry),
    appendBezierCurve(x + k * rx, y - ry, x + rx, y - k * ry, x + rx, y),
    closePath(),
  ];
}

/** Size of a line ending. */
const endingSize = (width: number): number => Math.max(6, 4 * width);

/** The ending at `tip` of a line that comes from `from`. */
function ending(kind: string, tip: Point, from: Point, width: number, style: Style): PDFOperator[] {
  const size = endingSize(width);
  const length = Math.hypot(tip[0] - from[0], tip[1] - from[1]) || 1;
  const direction: Point = [(tip[0] - from[0]) / length, (tip[1] - from[1]) / length];
  /** From the tip, `distance` away, at `degrees` from the direction of the line. */
  const at = (degrees: number, distance: number): Point => {
    const angle = (degrees * Math.PI) / 180;
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    return [
      tip[0] + distance * (direction[0] * cos - direction[1] * sin),
      tip[1] + distance * (direction[0] * sin + direction[1] * cos),
    ];
  };
  const shape = (operators: PDFOperator[]): PDFOperator[] => {
    const operator = paint(style);
    return operator ? [...operators, operator] : [];
  };
  switch (kind) {
    case 'OpenArrow':
      return [...path([at(150, size), tip, at(-150, size)], false), stroke()];
    case 'ROpenArrow':
      return [...path([at(30, size), tip, at(-30, size)], false), stroke()];
    case 'ClosedArrow':
      return shape(path([at(150, size), tip, at(-150, size)], true));
    case 'RClosedArrow':
      return shape(path([at(30, size), tip, at(-30, size)], true));
    case 'Butt':
      return [...path([at(90, size / 2), at(-90, size / 2)], false), stroke()];
    case 'Slash':
      return [...path([at(60, size / 2), at(-120, size / 2)], false), stroke()];
    case 'Square':
      return shape(
        path(
          [45, 135, 225, 315].map((degrees) => at(degrees, size / Math.SQRT2)),
          true,
        ),
      );
    case 'Diamond':
      return shape(
        path(
          [0, 90, 180, 270].map((degrees) => at(degrees, size / 2)),
          true,
        ),
      );
    case 'Circle':
      return shape(ellipse(tip[0], tip[1], size / 2, size / 2));
    default:
      return [];
  }
}

/** The corners of a quadrilateral, whichever order the application that wrote it used. */
interface Quad {
  readonly bottom: readonly [Point, Point];
  readonly top: readonly [Point, Point];
}

function quads(values: readonly number[]): Quad[] {
  const points = pairs(values);
  const out: Quad[] = [];
  for (let i = 0; i + 3 < points.length; i += 4) {
    const [a, b, c, d] = points.slice(i, i + 4) as [Point, Point, Point, Point];
    const sameWay = (b[0] - a[0]) * (d[0] - c[0]) + (b[1] - a[1]) * (d[1] - c[1]) >= 0;
    // Most applications: top left, top right, bottom left, bottom right. The PDF specification:
    // counterclockwise from the bottom left.
    out.push(sameWay ? { top: [a, b], bottom: [c, d] } : { bottom: [a, b], top: [d, c] });
  }
  return out;
}

/** A point of the quadrilateral: `along` the text, `up` from its bottom (0 to 1). */
function inside({ bottom, top }: Quad, along: number, up: number): Point {
  const mix = (a: Point, b: Point, t: number): Point => [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
  ];
  return mix(mix(bottom[0], bottom[1], along), mix(top[0], top[1], along), up);
}

const MAX_WAVES = 2000;

function markup(type: string, quad: Quad): PDFOperator[] {
  const [p, q] = quad.bottom;
  const height = Math.hypot(quad.top[0][0] - p[0], quad.top[0][1] - p[1]) || 1;
  const thickness = Math.max(0.5, height / 14) / height;
  const band = (from: number, to: number): PDFOperator[] => [
    ...path(
      [inside(quad, 0, from), inside(quad, 1, from), inside(quad, 1, to), inside(quad, 0, to)],
      true,
    ),
    fill(),
  ];
  if (type === 'highlight') return band(0, 1);
  if (type === 'underline') return band(thickness, 2 * thickness);
  if (type === 'strikeout') return band(0.5 - thickness / 2, 0.5 + thickness / 2);
  const length = Math.hypot(q[0] - p[0], q[1] - p[1]);
  const waves = Math.min(MAX_WAVES, Math.max(2, Math.round(length / (height / 7))));
  const wave = Array.from({ length: waves + 1 }, (_, i) =>
    inside(quad, i / waves, (i % 2 === 0 ? 1 : 3) * thickness),
  );
  return [setLineWidth(thickness * height), ...path(wave, false), stroke()];
}

/**
 * Draws an annotation other than a note or free text. Returns its rectangle and its appearance;
 * `color` is the one used when the annotation gives none.
 */
export function drawShape(
  pdf: PDFDocument,
  page: PDFPage,
  a: AnnotationData,
  color: string | undefined,
): { rect: UserRect; appearance: ReturnType<AppearanceCanvas['finish']> } {
  const canvas = new AppearanceCanvas(pdf, page, { userSpace: true });
  const opacity = a.opacity ?? 1;
  const width = a.borderWidth ?? 1;
  // A border without width is not drawn (PDF would draw the thinnest line).
  const style: Style = { stroke: width > 0 ? color : undefined, fill: a.interiorColor };
  const state = canvas.opacity(opacity, opacity, a.type === 'highlight' ? 'Multiply' : undefined);
  canvas.push(pushGraphicsState());
  if (state) canvas.push(setGraphicsState(state));
  if (color !== undefined) canvas.push(setStrokingRgbColor(...rgb(color)));

  let rect: UserRect;
  if (a.quadPoints) {
    if (color !== undefined) {
      canvas.push(setFillingRgbColor(...rgb(color)));
      for (const quad of quads(a.quadPoints)) canvas.push(...markup(a.type, quad));
    }
    rect = bounds(pairs(a.quadPoints), a.type === 'highlight' ? 0 : 1);
  } else {
    canvas.push(setLineWidth(width));
    if (style.fill !== undefined) canvas.push(setFillingRgbColor(...rgb(style.fill)));
    const dashes = a.dashes ?? [];
    const dashed = dashes.some((dash) => dash > 0) && dashes.every((dash) => dash >= 0);
    if (dashed) canvas.push(setDashPattern([...dashes], 0));
    const operator = paint(style);
    if (a.paths) {
      canvas.push(setLineCap(LineCapStyle.Round), setLineJoin(LineJoinStyle.Round));
      for (const values of a.paths) {
        const points = pairs(values);
        // A single point draws a dot (round caps).
        const line = points.length === 1 ? [...points, ...points] : points;
        if (style.stroke !== undefined) canvas.push(...path(line, false), stroke());
      }
      rect = bounds(a.paths.flatMap(pairs), width / 2 + 1);
    } else if (a.vertices) {
      const points = pairs(a.vertices);
      const closed = a.type === 'polygon';
      if (closed && operator) canvas.push(...path(points, true), operator);
      if (!closed && style.stroke !== undefined) {
        canvas.push(...path(points, false), stroke());
        if (dashed) canvas.push(setDashPattern([], 0));
        const [head = 'None', tail = 'None'] = a.lineEndings ?? [];
        const [first, second, beforeLast, last] = [
          points[0],
          points[1],
          points.at(-2),
          points.at(-1),
        ];
        if (first && second) canvas.push(...ending(head, first, second, width, style));
        if (last && beforeLast) canvas.push(...ending(tail, last, beforeLast, width, style));
      }
      rect = bounds(points, a.lineEndings ? endingSize(width) + width : width + 1);
    } else {
      const [left = 0, bottom = 0, right = 0, top = 0] = a.rect;
      rect = { left, bottom, right, top };
      const [fl = 0, ft = 0, fr = 0, fb = 0] = a.fringe ?? [];
      const inset = width / 2;
      const [x1, y1, x2, y2] = [
        left + fl + inset,
        bottom + fb + inset,
        right - fr - inset,
        top - ft - inset,
      ];
      if (operator && x2 > x1 && y2 > y1) {
        const outline =
          a.type === 'circle'
            ? ellipse((x1 + x2) / 2, (y1 + y2) / 2, (x2 - x1) / 2, (y2 - y1) / 2)
            : path(
                [
                  [x1, y1],
                  [x2, y1],
                  [x2, y2],
                  [x1, y2],
                ],
                true,
              );
        canvas.push(...outline, operator);
      }
    }
  }
  canvas.push(popGraphicsState());
  return { rect, appearance: canvas.finish(rect) };
}
