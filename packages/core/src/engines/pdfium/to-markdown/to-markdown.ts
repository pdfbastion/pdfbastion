/**
 * `toMarkdown()`: the text of a document with its titles, paragraphs, lists and tables. They come
 * from its tags when it has some, and from its layout otherwise. `toTables()` gives its tables alone.
 * Loaded on first use.
 */
import type { Table } from '../../../api/results.ts';
import type { PdfiumDocument } from '../adapter.ts';
import type { Block, ListItem, TableBlock, TextBlock } from './blocks.ts';
import { lineText } from './blocks.ts';
import { EDGE, withoutEdges } from './edges.ts';
import { escapeStart, inline, LEADERS, plainText } from './inline.ts';
import { isText, joinBlocks, mainSize, roundSize } from './join.ts';
import { layout } from './layout.ts';
import { type PageContent, readPage, type Segment } from './page.ts';
import { isTelling, readTagged } from './tagged.ts';

/** A size used for this share of the text is not one of titles. */
const COMMON = 0.15;

/** The size of the text: the largest of those used for much of it. */
function bodySize(pages: readonly PageContent[]): number {
  const sizes = new Map<number, number>();
  for (const { size, text } of pages.flatMap(({ segments }) =>
    segments.flatMap(({ pieces }) => pieces),
  )) {
    sizes.set(roundSize(size), (sizes.get(roundSize(size)) ?? 0) + text.length);
  }
  const all = [...sizes.values()].reduce((sum, length) => sum + length, 0);
  const common = [...sizes].filter(([, length]) => length >= COMMON * all).map(([size]) => size);
  return Math.max(0, ...common);
}

const NO_RULES = { level: [], upright: [] };

/** How much larger than the text a title is. */
const LARGER = 1.12;

const canBeTitle = ({ lines, level, quote }: TextBlock): boolean => {
  if (level !== undefined || quote === true || lines.length > 4) return false;
  const text = lines.map(lineText).join(' ');
  return text.length <= 200 && /\p{L}{2}/u.test(text) && !LEADERS.test(text);
};

/** Titles, from the size of their text, or its weight. */
function withTitles(blocks: readonly Block[], body: number): Block[] {
  if (blocks.some((block) => isText(block) && block.level !== undefined)) return [...blocks];
  const larger = (block: Block): number | undefined => {
    if (!isText(block) || !canBeTitle(block)) return undefined;
    const size = mainSize(block.lines);
    return size >= LARGER * body ? size : undefined;
  };
  const sizes: number[] = [];
  for (const size of blocks.flatMap((block) => larger(block) ?? []).sort((a, b) => b - a)) {
    if (size < 0.94 * (sizes.at(-1) ?? Infinity)) sizes.push(size);
  }
  const isBold = (block: Block | undefined): boolean =>
    isText(block) && block.lines.every((line) => line.every(({ bold }) => bold));
  return blocks.map((block, i) => {
    if (!isText(block)) return block;
    const size = larger(block);
    if (size !== undefined) {
      const level = sizes.findLastIndex((s) => size <= s) + 1;
      return { ...block, level: Math.min(6, Math.max(1, level)) };
    }
    const text = block.lines.map(lineText).join(' ');
    const next = blocks[i + 1];
    const alone =
      isBold(block) &&
      canBeTitle(block) &&
      block.lines.length === 1 &&
      text.length <= 100 &&
      !/[.,;:!?]$/.test(text) &&
      mainSize(block.lines) >= 0.95 * body &&
      next !== undefined &&
      !isBold(next);
    return alone ? { ...block, level: Math.min(6, sizes.length + 1) } : block;
  });
}

function writeList(items: readonly ListItem[]): string {
  /** How far the text of the last item of each depth is from the left. */
  const offsets: number[] = [];
  let kind = '';
  return items
    .map(({ depth, marker, lines }, i) => {
      const level = Math.min(depth, offsets.length);
      const left = level === 0 ? 0 : (offsets[level - 1] ?? 0);
      offsets.length = level;
      offsets.push(left + marker.length + 1);
      // Bullets, then numbers: two lists.
      const other = level === 0 && i > 0 && (marker === '-') !== (kind === '-');
      if (level === 0) kind = marker;
      return `${other ? '\n' : ''}${' '.repeat(left)}${marker} ${escapeStart(inline(lines))}`.trimEnd();
    })
    .join('\n');
}

function writeTable({ rows }: TableBlock): string {
  const cells = rows.map((row, r) =>
    row.map((lines) => inline(lines, { cell: true, plain: r === 0 })),
  );
  const line = (row: readonly string[]): string => `| ${row.join(' | ')} |`;
  const [header = [], ...others] = cells;
  return [line(header), line(header.map(() => '---')), ...others.map(line)].join('\n');
}

function write(block: Block): string {
  switch (block.kind) {
    case 'text': {
      const { lines, breaks, level, quote } = block;
      if (level !== undefined) {
        // A `#` at the end would be taken for the closing of the title.
        const text = inline(lines, { plain: true }).replace(/(#+)$/, '\\$1');
        return text === '' ? '' : `${'#'.repeat(level)} ${text}`;
      }
      const text = escapeStart(inline(lines, { breaks }))
        .split('\n')
        .map((line, i) => (i === 0 ? line : escapeStart(line)))
        .join('\n');
      return quote === true ? text.replace(/^/gm, '> ') : text;
    }
    case 'list':
      return writeList(block.items);
    case 'table':
      return writeTable(block);
    case 'code': {
      const longest = Math.max(2, ...[...block.text.matchAll(/`+/g)].map(([run]) => run.length));
      const fence = '`'.repeat(longest + 1);
      return `${fence}\n${block.text}\n${fence}`;
    }
  }
}

/** The parts of the pages (0-based `indexes`), what goes on from one to the next put together. */
function readBlocks(
  doc: PdfiumDocument,
  indexes: readonly number[],
  check: () => void,
): { readonly blocks: Block[]; readonly body: number } {
  const read: PageContent[] = [];
  for (const index of indexes) {
    check();
    read.push(readPage(doc, index));
  }
  const pages = withoutEdges(read);
  const body = bodySize(pages);
  const tagged = pages.some(({ tags }) => isTelling(tags));
  let blocks: Block[] = [];
  for (const [i, page] of pages.entries()) {
    check();
    const byTags = tagged ? readTagged(page) : undefined;
    let own: Block[];
    if (byTags) {
      const { blocks: tagsBlocks, rest } = byTags;
      const isHeader = ({ baseline }: Segment): boolean => baseline < EDGE * page.height;
      const header = layout({ ...NO_RULES, segments: rest.filter(isHeader) });
      const others = layout({ ...NO_RULES, segments: rest.filter((s) => !isHeader(s)) });
      own = [...header, ...tagsBlocks, ...others];
    } else own = layout(page);
    for (const segments of page.turned) own.push(...layout({ ...NO_RULES, segments }));
    const number = (indexes[i] ?? 0) + 1;
    blocks = joinBlocks(
      blocks,
      own.map((block) => (block.kind === 'table' ? { ...block, page: number } : block)),
    );
  }
  return { blocks, body };
}

/**
 * The pages (0-based `indexes`) as one Markdown text.
 *
 * @internal
 */
export function pagesToMarkdown(
  doc: PdfiumDocument,
  indexes: readonly number[],
  check: () => void,
): string {
  const { blocks, body } = readBlocks(doc, indexes, check);
  return withTitles(blocks, body)
    .map(write)
    .filter((text) => text !== '')
    .join('\n\n');
}

/**
 * The tables of the pages (0-based `indexes`), as the text of their cells.
 *
 * @internal
 */
export function pagesToTables(
  doc: PdfiumDocument,
  indexes: readonly number[],
  check: () => void,
): Table[] {
  return readBlocks(doc, indexes, check).blocks.flatMap((block) =>
    block.kind === 'table'
      ? [{ page: block.page ?? 1, rows: block.rows.map((row) => row.map(plainText)) }]
      : [],
  );
}
