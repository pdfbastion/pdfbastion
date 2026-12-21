/** Page headers, footers and page numbers: what is repeated around the text of each page. */
import { lineText } from './blocks.ts';
import type { PageContent, Segment } from './page.ts';
import { type Row, toRows } from './tables.ts';

/** The parts of a page at its top and bottom where headers and footers are. @internal */
export const EDGE = 0.12;

/** `3`, `- 3 -`, `Page 3 / 12`, once its numbers are replaced: nothing but a page number. */
const PAGE_NUMBER =
  /^[^\p{L}#]*(?:(?:page|p|seite|página|pagina|صفحة)\W*)?#(?:\W*(?:of|sur|de|von|di|من|\/)?\W*#)?[^\p{L}#]*$/iu;

const general = (text: string): string => text.replace(/\d+/g, '#').toLowerCase();
const rowText = (row: Row): string => row.segments.map(({ pieces }) => lineText(pieces)).join(' ');

/** What a row is, when it is repeated: its text without its numbers, and how high it is. */
const keyOf = (row: Row): string => `${Math.round(row.baseline / 3)} ${general(rowText(row))}`;

interface Edge {
  /** Rows in the part of the page, the outermost first, and the ones after them. */
  readonly rows: readonly Row[];
  /** How many of `rows` are in the part. */
  readonly within: number;
}

function edges(page: PageContent): Edge[] {
  const rows = toRows(page.segments);
  const limit = EDGE * page.height;
  const reversed = [...rows].reverse();
  return [
    { rows, within: rows.filter(({ baseline }) => baseline < limit).length },
    {
      rows: reversed,
      within: rows.filter(({ baseline }) => baseline > page.height - limit).length,
    },
  ];
}

/**
 * How many rows are around the text: repeated from page to page, next to each other from the edge
 * on, and further from the text than its own lines are from each other. The first rows of a table
 * that goes on from page to page are not.
 */
function around({ rows, within }: Edge, isRepeated: (row: Row) => boolean): number {
  let count = 0;
  while (count < within) {
    const row = rows[count];
    if (!row || !isRepeated(row)) break;
    count += 1;
  }
  const space = (i: number): number =>
    Math.abs((rows[i + 1]?.baseline ?? Infinity) - (rows[i]?.baseline ?? 0));
  for (; count > 0; count -= 1) {
    const [after, next] = [space(count - 1), space(count)];
    if (after === Infinity || next === Infinity || after > 1.2 * next) break;
  }
  return count;
}

/** On how many pages each row is. */
function tally(pages: readonly (readonly Row[])[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const rows of pages) {
    for (const key of new Set(rows.map(keyOf))) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

const numbersOf = (text: string): number[] => [...text.matchAll(/\d+/g)].map(([n]) => Number(n));

/**
 * Pages without what is repeated around their text. The first time stays, since an address or a
 * reference may be written nowhere else; page numbers do not.
 *
 * @internal
 */
export function withoutEdges(pages: readonly PageContent[]): PageContent[] {
  if (pages.length < 3) return [...pages];
  const all = pages.map(edges);
  const counts = tally(
    all.map((parts) => parts.flatMap(({ rows, within }) => rows.slice(0, within))),
  );
  // Left and right pages often differ: a third of the pages is enough.
  const often = Math.max(3, pages.length / 3);
  // A page with little text says nothing of its space around it: the other pages do.
  const apart = tally(
    all.map((parts) =>
      parts.flatMap((part) =>
        part.rows.slice(
          0,
          around(part, (row) => (counts.get(keyOf(row)) ?? 0) >= often),
        ),
      ),
    ),
  );
  const isAround = (row: Row): boolean => {
    const key = keyOf(row);
    const count = counts.get(key) ?? 0;
    return count >= often && (apart.get(key) ?? 0) >= count / 2;
  };
  const found = all.map((parts) => [
    ...new Set(
      parts.flatMap(({ rows, within }) => {
        const end = rows.findIndex((row, i) => i >= within || !isAround(row));
        return rows.slice(0, end === -1 ? rows.length : end).flatMap(({ segments }) => segments);
      }),
    ),
  ]);

  // "Annual report 12": the number that grows with the pages is not part of the text.
  const growing = new Map<string, number>();
  found.forEach((segments, page) => {
    for (const { pieces } of segments) {
      const text = lineText(pieces);
      numbersOf(text).forEach((number, i) => {
        const key = `${general(text)} ${i} ${number - page}`;
        growing.set(key, (growing.get(key) ?? 0) + 1);
      });
    }
  });
  const exact = (text: string, page: number): string => {
    let i = -1;
    return text.replace(/\d+/g, (number) => {
      i += 1;
      const key = `${general(text)} ${i} ${Number(number) - page}`;
      return (growing.get(key) ?? 0) >= often ? '#' : number;
    });
  };

  const seen = new Set<string>();
  return pages.map((page, n) => {
    const dropped = new Set<Segment>();
    for (const segment of found[n] ?? []) {
      const text = lineText(segment.pieces);
      const known = exact(text, n);
      if (seen.has(known) || PAGE_NUMBER.test(general(text))) dropped.add(segment);
      seen.add(known);
    }
    const segments = page.segments.filter((segment) => !dropped.has(segment));
    // A page that says nothing else is not a repeated header.
    return segments.length === 0 ? page : { ...page, segments };
  });
}
