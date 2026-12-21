/**
 * The parts of a page, from where its texts are: columns, tables, paragraphs, lists, code. For
 * files without tags.
 */
import {
  type Block,
  type CodeBlock,
  type Line,
  lineText,
  type ListItem,
  type Marker,
  markerOf,
  withoutStart,
} from './blocks.ts';
import { hasLeaders } from './inline.ts';
import { joinBlocks } from './join.ts';
import type { PageContent, Segment } from './page.ts';
import { alignedTable, drawnTables, gutters, type Row, rowLine, toRows } from './tables.ts';

interface FlowLine {
  readonly line: Line;
  readonly text: string;
  readonly x0: number;
  readonly x1: number;
  readonly baseline: number;
  readonly size: number;
  readonly mono: boolean;
}

/** Space around a column, as a share of the font size. */
const GUTTER = 1.2;
/** Texts of a column fill at least this share of its width. */
const FULL = 0.6;
const MAX_DEPTH = 8;

const median = (values: readonly number[]): number =>
  [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;

/** A bullet far from its text is not a column: they are put together. */
function withMarkers(rows: readonly Row[]): Row[] {
  return rows.map((row) => {
    const [first, second, ...others] = row.segments;
    if (!first || !second) return row;
    const text = lineText(first.pieces);
    const marker = markerOf(`${text} `);
    if (!marker || marker.length !== text.length || second.x0 - first.x1 > 4 * row.size) return row;
    const joined: Segment = {
      ...second,
      pieces: [...first.pieces, ...second.pieces],
      x0: first.x0,
    };
    return { ...row, segments: [joined, ...others] };
  });
}

type Gap = ReturnType<typeof gutters>[number];

/** The rows from `start` on that leave the same places empty. */
function band(rows: readonly Row[], start: number): { end: number; gaps: Gap[] } | undefined {
  let found: { end: number; gaps: Gap[] } | undefined;
  for (let end = start + 1; end <= rows.length; end += 1) {
    const taken = rows.slice(start, end);
    const gaps = gutters(taken, GUTTER * median(taken.map(({ size }) => size)));
    if (gaps.length > 0) found = { end, gaps };
    else if (found) break;
    else if (end - start > 2) break;
  }
  if (!found) return undefined;
  // Lines at the end that are only on one side, after a space or in another size, are not in it.
  let { end } = found;
  const sides = (row: Row | undefined): number =>
    new Set(row?.segments.map(({ x0 }) => found.gaps.filter(({ from }) => x0 > from).length) ?? [])
      .size;
  for (let i = end - 1; i > start && sides(rows[i]) < 2; i -= 1) {
    const above = (rows[i]?.baseline ?? 0) - (rows[i - 1]?.baseline ?? 0);
    if (above > 2.2 * (rows[i]?.size ?? 0)) end = i;
  }
  const kept = rows.slice(start, end);
  const gaps = gutters(kept, GUTTER * median(kept.map(({ size }) => size)));
  return gaps.length > 0 ? { end, gaps } : undefined;
}

/** The segments of each column. */
function columns(rows: readonly Row[], gaps: readonly Gap[]): Segment[][] {
  const out: Segment[][] = Array.from({ length: gaps.length + 1 }, () => []);
  for (const segment of rows.flatMap((row) => row.segments)) {
    out[gaps.filter(({ from }) => (segment.x0 + segment.x1) / 2 > from).length]?.push(segment);
  }
  return out;
}

/** Whether a column holds running text, rather than the cells of a table. */
function isProse(segments: readonly Segment[]): boolean {
  if (segments.length < 3) return false;
  const width =
    Math.max(...segments.map(({ x1 }) => x1)) - Math.min(...segments.map(({ x0 }) => x0));
  const widths = segments.map(({ x0, x1 }) => x1 - x0);
  const length = median(segments.map(({ pieces }) => lineText(pieces).length));
  return median(widths) >= FULL * width && length >= 18;
}

function toFlow(row: Row): FlowLine {
  const line = rowLine(row);
  // The size of most of its text: a large first letter does not count.
  const sizes = new Map<number, number>();
  for (const { size, text } of line) sizes.set(size, (sizes.get(size) ?? 0) + text.length);
  const [size = row.size] = [...sizes].sort((a, b) => b[1] - a[1])[0] ?? [];
  return {
    line,
    text: lineText(line),
    x0: Math.min(...row.segments.map(({ x0 }) => x0)),
    x1: Math.max(...row.segments.map(({ x1 }) => x1)),
    baseline: row.baseline,
    size,
    mono: line.every(({ mono }) => mono),
  };
}

/** Lines of code, with the spaces at their start. */
function code(
  lines: readonly Pick<FlowLine, 'line' | 'text' | 'x0' | 'x1' | 'baseline'>[],
): string {
  const left = Math.min(...lines.map(({ x0 }) => x0));
  const advances = lines.map(({ text, x0, x1 }) => (x1 - x0) / Math.max(1, text.length));
  const advance = Math.max(median(advances), 0.1);
  const spacing = median(lines.slice(1).map((l, i) => l.baseline - (lines[i]?.baseline ?? 0)));
  return lines
    .map(({ line, x0, baseline }, i) => {
      const above = baseline - (lines[i - 1]?.baseline ?? baseline);
      const empty = i > 0 && spacing > 0 && above > 1.6 * spacing ? '\n' : '';
      let text = ' '.repeat(Math.round((x0 - left) / advance));
      line.forEach((piece, n) => {
        const before = line[n - 1];
        const gap = before ? Math.round((piece.x0 - before.x1) / advance) : 0;
        text += (piece.space && before ? ' '.repeat(Math.max(1, gap)) : '') + piece.text;
      });
      return empty + text;
    })
    .join('\n');
}

/** Lines all in a typewriter font, as code. @internal */
export function codeBlock(lines: readonly Line[]): CodeBlock | undefined {
  if (lines.length < 2 || !lines.every((line) => line.every(({ mono }) => mono))) return undefined;
  const flat = lines.map((line) => ({
    line,
    text: lineText(line),
    x0: Math.min(...line.map(({ x0 }) => x0)),
    x1: Math.max(...line.map(({ x1 }) => x1)),
    baseline: line[0]?.baseline ?? 0,
  }));
  return { kind: 'code', text: code(flat) };
}

interface Open {
  readonly lines: FlowLine[];
  readonly breaks: Set<number>;
  readonly marker: Marker | undefined;
}

/** Numbers that have the next or the previous one next to them: others start a sentence. */
function trueMarkers(lines: readonly FlowLine[]): (Marker | undefined)[] {
  const markers = lines.map(({ text }) => markerOf(text));
  const numbers = markers.flatMap((marker, i) =>
    marker?.number === undefined ? [] : [{ i, number: marker.number, x: lines[i]?.x0 ?? 0 }],
  );
  return markers.map((marker, i) => {
    if (marker?.number === undefined) return marker;
    const x = lines[i]?.x0 ?? 0;
    const size = lines[i]?.size ?? 0;
    const paired = numbers.some(
      (other) =>
        Math.abs(other.x - x) < size &&
        ((other.i > i && other.number === (marker.number ?? 0) + 1) ||
          (other.i < i && other.number === (marker.number ?? 0) - 1)),
    );
    return paired ? marker : undefined;
  });
}

/** Lines in one column, to paragraphs, lists and code. */
function flow(rows: readonly Row[]): Block[] {
  const lines = rows.map(toFlow);
  const markers = trueMarkers(lines);
  const right = Math.max(...lines.map(({ x1 }) => x1));
  const gaps = lines
    .slice(1)
    .map((line, i) => (line.baseline - (lines[i]?.baseline ?? 0)) / line.size)
    .filter((gap) => gap > 0.8 && gap < 2.2);
  const usual = gaps.length > 0 ? median(gaps) : 1.2;

  const opens: Open[] = [];
  lines.forEach((line, i) => {
    const marker = markers[i];
    const open = opens.at(-1);
    const before = lines[i - 1];
    if (!open || !before || marker) {
      opens.push({ lines: [line], breaks: new Set(), marker });
      return;
    }
    const [first] = open.lines;
    const gap = (line.baseline - before.baseline) / line.size;
    const resized = Math.abs(line.size - before.size) > 0.08 * Math.max(line.size, before.size);
    const far = gap > Math.max(1.25 * usual, usual + 0.25);
    const outdented = open.marker !== undefined && line.x0 < (first?.x0 ?? 0) + 0.5 * line.size;
    if (resized || far || line.mono !== before.mono || outdented) {
      opens.push({ lines: [line], breaks: new Set(), marker });
      return;
    }
    if (line.mono) {
      open.lines.push(line);
      return;
    }
    // Would the first word have fit at the end of the line before? Then the line ends there.
    const word = line.text.split(/\s/, 1)[0]?.length ?? 0;
    const advance = (line.x1 - line.x0) / Math.max(1, line.text.length);
    const short = before.x1 + (word + 1.5) * advance < right;
    const indented = line.x0 > before.x0 + 0.8 * line.size && open.marker === undefined;
    const ended = /[.!?:…»"”)]$/.test(before.text);
    const styled = line.line.every(({ bold }) => bold) !== before.line.every(({ bold }) => bold);
    if ((short && (ended || indented || styled)) || (indented && ended && open.lines.length > 1)) {
      opens.push({ lines: [line], breaks: new Set(), marker });
    } else {
      if (short || hasLeaders(before.line)) open.breaks.add(open.lines.length);
      open.lines.push(line);
    }
  });

  const blocks: Block[] = [];
  let items: { item: ListItem; x: number }[] = [];
  const endList = (): void => {
    if (items.length > 0) blocks.push({ kind: 'list', items: items.map(({ item }) => item) });
    items = [];
  };
  for (const { lines: own, breaks, marker } of opens) {
    const [first] = own;
    if (!first) continue;
    if (!marker) {
      endList();
      if (first.mono && (own.length > 1 || /[{};=()<>$]/.test(first.text))) {
        blocks.push({ kind: 'code', text: code(own) });
      } else blocks.push({ kind: 'text', lines: own.map(({ line }) => line), breaks });
      continue;
    }
    const x = first.x0;
    // Depth: how many items above, each less indented than the one before, this one is under.
    let depth = 0;
    for (let i = items.length - 1; i >= 0; i -= 1) {
      const other = items[i];
      if (!other) break;
      if (Math.abs(other.x - x) <= 0.6 * first.size) depth = other.item.depth;
      else if (other.x < x) depth = other.item.depth + 1;
      else continue;
      break;
    }
    const lead = withoutStart(first.line, marker.length);
    items.push({
      item: {
        depth,
        marker: marker.marker,
        lines: [lead, ...own.slice(1).map(({ line }) => line)],
      },
      x,
    });
  }
  endList();
  return blocks;
}

function region(segments: readonly Segment[], depth: number): Block[] {
  const rows = withMarkers(toRows(segments));
  const blocks: Block[] = [];
  let pending: Row[] = [];
  const flush = (): void => {
    if (pending.length > 0) blocks.push(...flow(pending));
    pending = [];
  };
  for (let i = 0; i < rows.length;) {
    const row = rows[i];
    if (!row) break;
    const found = depth < MAX_DEPTH ? band(rows, i) : undefined;
    if (found && found.end - i >= 2) {
      const own = rows.slice(i, found.end);
      const sides = columns(own, found.gaps);
      const shared = own.filter((r) => r.segments.length > 1).length;
      const prose = sides.filter(isProse).length;
      if (own.length >= 3 && (prose === sides.length || shared < 0.4 * own.length)) {
        flush();
        const whole = sides.reduce<Block[]>(
          (sofar, side) => joinBlocks(sofar, region(side, depth + 1)),
          [],
        );
        blocks.push(...whole);
        i = found.end;
        continue;
      }
      // A line of text before the table is not its first row, and may hide its columns.
      const start = i + own.findIndex((r) => r.segments.length > 1);
      const inner = shared >= 2 ? band(rows, start) : undefined;
      const table = inner && alignedTable(rows.slice(start, inner.end), inner.gaps);
      if (table) {
        pending.push(...rows.slice(i, start));
        flush();
        blocks.push(table);
        i = inner.end;
        continue;
      }
    }
    pending.push(row);
    i += 1;
  }
  flush();
  return blocks;
}

/** @internal */
export function layout(page: Pick<PageContent, 'level' | 'upright' | 'segments'>): Block[] {
  const { tables, rest } = drawnTables(page, page.segments);
  if (tables.length === 0) return region(rest, 0);
  // Each table stands for its place: what is above it comes before.
  const blocks: Block[] = [];
  let left = rest;
  for (const { block, top } of [...tables].sort((a, b) => a.top - b.top)) {
    const above = left.filter(({ baseline }) => baseline < top + 2);
    blocks.push(...region(above, 0), block);
    left = left.filter(({ baseline }) => baseline >= top + 2);
  }
  return [...blocks, ...region(left, 0)];
}
