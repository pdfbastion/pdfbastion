/** What goes on from one page, or one column, to the next: put together again. */
import { type Block, type Line, lineText, type TableBlock, type TextBlock } from './blocks.ts';

/** @internal */
export const roundSize = (size: number): number => Math.round(size * 2) / 2;

/** @internal */
export const isText = (block: Block | undefined): block is TextBlock => block?.kind === 'text';

/** The size of most of a text. @internal */
export function mainSize(lines: readonly Line[]): number {
  const sizes = new Map<number, number>();
  for (const { size, text } of lines.flat()) {
    sizes.set(roundSize(size), (sizes.get(roundSize(size)) ?? 0) + text.length);
  }
  return [...sizes].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0;
}

const sameLines = (a: readonly Line[], b: readonly Line[]): boolean =>
  a.map(lineText).join(' ') === b.map(lineText).join(' ');

/** The blocks of two pages or columns: a paragraph or a table that goes on is put together. @internal */
export function joinBlocks(before: Block[], after: Block[]): Block[] {
  const last = before.at(-1);
  const [first, ...others] = after;
  if (isText(last) && isText(first) && last.level === undefined && first.level === undefined) {
    const end = lineText(last.lines.at(-1) ?? []);
    const start = lineText(first.lines[0] ?? []);
    const [a, b] = [mainSize(last.lines), mainSize(first.lines)];
    if (/[\p{L}\p{N},\u00ad-]$/u.test(end) && /^\p{Ll}/u.test(start) && a === b) {
      const breaks = new Set([
        ...last.breaks,
        ...[...first.breaks].map((n) => n + last.lines.length),
      ]);
      const joined: TextBlock = { ...last, lines: [...last.lines, ...first.lines], breaks };
      return [...before.slice(0, -1), joined, ...others];
    }
  }
  if (last?.kind === 'table' && first?.kind === 'table') {
    const [header = []] = last.rows;
    const [again = []] = first.rows;
    if (header.length === again.length) {
      const repeated = header.every((cell, i) => sameLines(cell, again[i] ?? []));
      const rows = repeated ? first.rows.slice(1) : first.rows;
      const [next = []] = rows;
      const filled = next.filter((cell) => cell.length > 0).length;
      const row = last.rows.at(-1);
      // The end of a cell that the page cut.
      const cut = row !== undefined && filled === 1 && next[0]?.length === 0;
      const joined: TableBlock = {
        kind: 'table',
        rows: cut
          ? [
              ...last.rows.slice(0, -1),
              row.map((cell, i) => [...cell, ...(next[i] ?? [])]),
              ...rows.slice(1),
            ]
          : [...last.rows, ...rows],
      };
      return [...before.slice(0, -1), joined, ...others];
    }
  }
  return [...before, ...after];
}
