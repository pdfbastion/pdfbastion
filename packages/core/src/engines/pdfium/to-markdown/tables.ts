/** Tables: those drawn with lines, and those whose texts are only aligned. */
import type { Line, TableBlock } from './blocks.ts';
import type { PageContent, Rule, Segment } from './page.ts';

/** Lines this close, in points, are one, or touch each other. */
const NEAR = 3;

interface Grid {
  readonly xs: readonly number[];
  readonly ys: readonly number[];
}

/** Values without those closer than `NEAR` to the one before. */
function distinct(values: readonly number[]): number[] {
  const out: number[] = [];
  for (const value of [...values].sort((a, b) => a - b)) {
    if (value - (out.at(-1) ?? -Infinity) > NEAR) out.push(value);
  }
  return out;
}

/** Groups of lines that cross or touch each other. */
function grids(level: readonly Rule[], upright: readonly Rule[]): Grid[] {
  const parent = [...level, ...upright].map((_, i) => i);
  const root = (i: number): number => {
    let at = i;
    while (parent[at] !== at) {
      parent[at] = parent[parent[at] ?? at] ?? at;
      at = parent[at] ?? at;
    }
    return at;
  };
  level.forEach((h, i) => {
    upright.forEach((v, j) => {
      if (v.at < h.from - NEAR || v.at > h.to + NEAR) return;
      if (h.at < v.from - NEAR || h.at > v.to + NEAR) return;
      parent[root(i)] = root(level.length + j);
    });
  });
  const groups = new Map<number, { ys: number[]; xs: number[] }>();
  parent.forEach((_, i) => {
    const key = root(i);
    const group = groups.get(key) ?? { ys: [], xs: [] };
    groups.set(key, group);
    if (i < level.length) group.ys.push(level[i]?.at ?? 0);
    else group.xs.push(upright[i - level.length]?.at ?? 0);
  });
  return [...groups.values()]
    .map(({ xs, ys }) => ({ xs: distinct(xs), ys: distinct(ys) }))
    .filter(({ xs, ys }) => xs.length >= 3 && ys.length >= 2);
}

/** Segments on one line, from left to right. */
export interface Row {
  readonly baseline: number;
  readonly size: number;
  readonly segments: readonly Segment[];
}

/** @internal */
export function toRows(segments: readonly Segment[]): Row[] {
  const rows: { baseline: number; size: number; segments: Segment[] }[] = [];
  for (const segment of [...segments].sort((a, b) => a.baseline - b.baseline)) {
    const row = rows.at(-1);
    if (row && segment.baseline - row.baseline <= 0.3 * Math.min(row.size, segment.size)) {
      row.segments.push(segment);
      row.size = Math.max(row.size, segment.size);
    } else {
      rows.push({ baseline: segment.baseline, size: segment.size, segments: [segment] });
    }
  }
  for (const row of rows) row.segments.sort((a, b) => a.x0 - b.x0);
  return rows;
}

const RTL = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/;

/** The segments of a row as one line, in reading order. @internal */
export function rowLine(row: Row): Line {
  const rtl = row.segments.filter(({ pieces }) => pieces.some(({ text }) => RTL.test(text)));
  // Written from right to left, with parts from left to right: PDFium has put them in order.
  const ordered =
    rtl.length > 0 ? [...row.segments].sort((a, b) => a.order - b.order) : row.segments;
  return ordered.flatMap(({ pieces }) => pieces);
}

const middle = ({ x0, x1 }: Segment): number => (x0 + x1) / 2;

/** Index of the slot of `edges` that holds `value`, `-1` when outside. */
function slot(edges: readonly number[], value: number): number {
  if (value < (edges[0] ?? 0) - NEAR || value > (edges.at(-1) ?? 0) + NEAR) return -1;
  const next = edges.findIndex((edge) => edge > value);
  return Math.min(Math.max(next === -1 ? edges.length - 1 : next, 1), edges.length - 1) - 1;
}

/** @internal */
export interface FoundTable {
  readonly block: TableBlock;
  readonly top: number;
  readonly bottom: number;
  readonly left: number;
  readonly right: number;
}

type Cells = Line[][];

/** Without its empty columns and rows; `undefined` when no table is left. */
function tidy(rows: readonly Cells[]): Cells[] | undefined {
  const filled = rows.filter((row) => row.some((cell) => cell.length > 0));
  const width = Math.max(0, ...filled.map((row) => row.length));
  const columns = Array.from({ length: width }, (_, c) => c).filter((c) =>
    filled.some((row) => (row[c] ?? []).length > 0),
  );
  if (columns.length < 2 || filled.length < 2) return undefined;
  return filled.map((row) => columns.map((c) => row[c] ?? []));
}

/** The tables drawn with lines, and the segments that are in none. @internal */
export function drawnTables(
  { level, upright }: Pick<PageContent, 'level' | 'upright'>,
  segments: readonly Segment[],
): { tables: FoundTable[]; rest: Segment[] } {
  const tables: FoundTable[] = [];
  let rest = [...segments];
  // Small ones first: a frame around a whole page must not take what is in it.
  const found = grids(level, upright).sort(
    (a, b) => (a.xs.at(-1) ?? 0) - (a.xs[0] ?? 0) - ((b.xs.at(-1) ?? 0) - (b.xs[0] ?? 0)),
  );
  for (const { xs, ys } of found) {
    const cells: Segment[][][] = Array.from({ length: ys.length - 1 }, () =>
      Array.from({ length: xs.length - 1 }, () => []),
    );
    const inside = new Set<Segment>();
    for (const segment of rest) {
      const column = slot(xs, middle(segment));
      const row = slot(ys, segment.baseline - 0.3 * segment.size);
      if (column < 0 || row < 0) continue;
      cells[row]?.[column]?.push(segment);
      inside.add(segment);
    }
    // Lines around a few words are a drawing.
    const all = cells.flat();
    if (all.filter((cell) => cell.length > 0).length < Math.max(3, 0.25 * all.length)) continue;
    const rows = cells.flatMap((row) => splitRow(row, ys.length <= 3));
    const tidied = tidy(rows);
    if (!tidied) continue;
    tables.push({
      block: { kind: 'table', rows: tidied },
      top: ys[0] ?? 0,
      bottom: ys.at(-1) ?? 0,
      left: xs[0] ?? 0,
      right: xs.at(-1) ?? 0,
    });
    rest = rest.filter((segment) => !inside.has(segment));
  }
  return { tables, rest };
}

/** The lines of each cell; several rows when only the header and the frame are drawn. */
function splitRow(row: readonly Segment[][], may: boolean): Cells[] {
  const lines = row.map((cell) => toRows(cell));
  const counts = lines.map((cell) => cell.length).filter((count) => count > 0);
  const [first = 0] = counts;
  if (may && first >= 2 && counts.length >= 2 && counts.every((count) => count === first)) {
    const aligned = lines.every((cell) =>
      cell.every(
        ({ baseline, size }, i) =>
          Math.abs(baseline - (lines.find((c) => c.length > 0)?.[i]?.baseline ?? 0)) < size / 2,
      ),
    );
    if (aligned) {
      return Array.from({ length: first }, (_, i) =>
        lines.map((cell) => {
          const line = cell[i];
          return line ? [rowLine(line)] : [];
        }),
      );
    }
  }
  return [lines.map((cell) => cell.map(rowLine))];
}

/** Places that no segment covers, between the first and the last. @internal */
export function gutters(
  rows: readonly Row[],
  width: number,
): { readonly from: number; readonly to: number }[] {
  const spans = rows
    .flatMap(({ segments }) => segments.map(({ x0, x1 }) => ({ x0, x1 })))
    .sort((a, b) => a.x0 - b.x0);
  const out: { from: number; to: number }[] = [];
  let end = spans[0]?.x1 ?? 0;
  for (const { x0, x1 } of spans) {
    if (x0 - end >= width) out.push({ from: end, to: x0 });
    end = Math.max(end, x1);
  }
  return out;
}

/** A table whose texts are only aligned, given the gaps between its columns. @internal */
export function alignedTable(
  rows: readonly Row[],
  gaps: readonly { readonly from: number; readonly to: number }[],
): TableBlock | undefined {
  const column = (segment: Segment): number =>
    gaps.filter(({ from }) => middle(segment) > from).length;
  const spacing = rows
    .slice(1)
    .map(({ baseline }, i) => baseline - (rows[i]?.baseline ?? 0))
    .sort((a, b) => a - b);
  const usual = spacing[Math.floor(spacing.length / 2)] ?? 0;
  const out: Cells[] = [];
  rows.forEach((row, i) => {
    const cells: Segment[][] = Array.from({ length: gaps.length + 1 }, () => []);
    for (const segment of row.segments) cells[column(segment)]?.push(segment);
    const lines = cells.map((segments): Line[] =>
      segments.length === 0 ? [] : [rowLine({ ...row, segments })],
    );
    const last = out.at(-1);
    const above = row.baseline - (rows[i - 1]?.baseline ?? 0);
    const only = lines.filter((cell) => cell.length > 0).length === 1;
    // The rest of a cell, on a line of its own.
    const rest = only && (lines[0]?.length === 0 || above < 0.85 * usual) && above < 1.6 * row.size;
    if (last && rest) lines.forEach((cell, c) => last[c]?.push(...cell));
    else out.push(lines);
  });
  const tidied = tidy(out);
  return tidied && { kind: 'table', rows: tidied };
}
