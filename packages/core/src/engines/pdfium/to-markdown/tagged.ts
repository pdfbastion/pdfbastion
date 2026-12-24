/** The parts of a page, from its tags. */
import {
  type Block,
  type Line,
  lineText,
  type ListItem,
  markerOf,
  withoutStart,
} from './blocks.ts';
import { codeBlock } from './layout.ts';
import type { PageContent, Piece, Segment } from './page.ts';
import type { Tag } from './tags.ts';

const TITLE = /^H([1-6])$/;
/** Tags that say more than "here is a text". */
const TELLING = /^(?:H[1-6]?|Title|L|Table)$/;
const TEXT = new Set(['P', 'H', 'Title', 'Caption', 'Note', 'FENote', 'BlockQuote', 'TOCI']);
/** Tags inside a text. */
const INLINE = new Set([
  'Span', 'Link', 'Quote', 'Reference', 'BibEntry', 'Annot', 'Em', 'Strong', 'Sub', 'Lbl', 'Ruby',
  'RB', 'RT', 'RP', 'Warichu', 'WT', 'WP', 'Code',
]); // prettier-ignore

/** Whether the tags tell titles, lists or tables apart from other texts. @internal */
export function isTelling(tags: readonly Tag[]): boolean {
  return tags.some(
    ({ type, children }) =>
      TELLING.test(type) || isTelling(children.filter((child) => typeof child !== 'number')),
  );
}

class Reader {
  readonly blocks: Block[] = [];
  readonly #marks = new Map<number, Piece[]>();
  readonly #used = new Set<number>();

  constructor(segments: readonly Segment[]) {
    for (const piece of segments.flatMap(({ pieces }) => pieces)) {
      if (piece.mark < 0) continue;
      const own = this.#marks.get(piece.mark);
      if (own) own.push(piece);
      else this.#marks.set(piece.mark, [piece]);
    }
  }

  /** Whether a mark was read under a tag. */
  used(mark: number): boolean {
    return this.#used.has(mark);
  }

  /** All the text under a tag, line by line. */
  #lines(tag: Tag | readonly number[], skip?: (tag: Tag) => boolean): Line[] {
    const pieces: Piece[] = [];
    const visit = (child: Tag | number): void => {
      if (typeof child === 'number') {
        if (this.#used.has(child)) return;
        this.#used.add(child);
        pieces.push(...(this.#marks.get(child) ?? []));
      } else if (!skip?.(child)) child.children.forEach(visit);
    };
    ('children' in tag ? tag.children : tag).forEach(visit);
    const lines: Piece[][] = [];
    for (const piece of pieces) {
      const last = lines.at(-1)?.at(-1);
      const same =
        last !== undefined &&
        Math.abs(last.baseline - piece.baseline) < 0.55 * Math.max(last.size, piece.size);
      if (same) lines.at(-1)?.push(piece);
      else lines.push([piece]);
    }
    return lines;
  }

  #text(lines: readonly Line[], extra: { level?: number; quote?: boolean } = {}): void {
    if (lines.length === 0) return;
    const code = extra.level === undefined ? codeBlock(lines) : undefined;
    if (code) {
      this.blocks.push(code);
      return;
    }
    this.blocks.push({ kind: 'text', lines, breaks: new Set(), ...extra });
  }

  read(tags: readonly (Tag | number)[]): void {
    let loose: number[] = [];
    const flush = (): void => {
      if (loose.length > 0) this.#text(this.#lines(loose));
      loose = [];
    };
    for (const tag of tags) {
      if (typeof tag === 'number') {
        loose.push(tag);
        continue;
      }
      // Words of a text that has no tag of its own.
      if (INLINE.has(tag.type) && loose.length > 0) {
        loose.push(...marksOf(tag));
        continue;
      }
      flush();
      this.#tag(tag);
    }
    flush();
  }

  #tag(tag: Tag): void {
    const { type, children } = tag;
    const level = TITLE.exec(type)?.[1];
    if (level !== undefined) this.#text(this.#lines(tag), { level: Number(level) });
    else if (type === 'Title') this.#text(this.#lines(tag), { level: 1 });
    else if (type === 'H') this.#text(this.#lines(tag), { level: 2 });
    else if (type === 'L') this.#list(tag);
    else if (type === 'Table') this.#table(tag);
    else if (type === 'Artifact') return;
    else if (TEXT.has(type) || INLINE.has(type)) {
      // Some software puts a list or a table inside a paragraph.
      if (children.some((child) => typeof child !== 'number' && isBlock(child)))
        this.read(children);
      else this.#text(this.#lines(tag), type === 'BlockQuote' ? { quote: true } : {});
    } else this.read(children);
  }

  #list(list: Tag): void {
    const items: ListItem[] = [];
    const after: Tag[] = [];
    const visit = (tag: Tag, depth: number): void => {
      for (const child of tag.children) {
        if (typeof child === 'number') continue;
        if (child.type === 'L') visit(child, depth + 1);
        else {
          const inner: Tag[] = [];
          const lines = this.#lines(child, (under) => {
            if (under.type === 'L') inner.push(under);
            else if (under.type === 'Table') after.push(under);
            else return false;
            return true;
          });
          const [first, ...others] = lines;
          if (first) {
            const marker = markerOf(`${lineText(first)} `);
            const lead = marker ? withoutStart(first, marker.length) : first;
            // The marker may be alone on its line, a little higher than the text.
            items.push({
              depth,
              marker: marker?.marker ?? '-',
              lines: lead.length > 0 ? [lead, ...others] : others,
            });
          }
          for (const under of inner) visit(under, depth + 1);
        }
      }
    };
    visit(list, 0);
    if (items.length > 0) this.blocks.push({ kind: 'list', items });
    for (const table of after) this.#table(table);
  }

  #table(table: Tag): void {
    const rows: Line[][][] = [];
    const captions: Tag[] = [];
    const visit = (tag: Tag): void => {
      if (tag.type === 'TR') {
        rows.push(
          tag.children.flatMap((cell) => (typeof cell === 'number' ? [] : [this.#lines(cell)])),
        );
      } else if (tag.type === 'Caption') captions.push(tag);
      else for (const child of tag.children) if (typeof child !== 'number') visit(child);
    };
    visit(table);
    for (const caption of captions) this.#text(this.#lines(caption));
    const filled = rows.filter((row) => row.some((cell) => cell.length > 0));
    const width = Math.max(0, ...filled.map((row) => row.length));
    // One column or one row: a frame, used to place texts.
    if (width < 2 || filled.length < 2) {
      for (const cell of filled.flat()) this.#text(cell);
      return;
    }
    this.blocks.push({
      kind: 'table',
      rows: filled.map((row) => Array.from({ length: width }, (_, c) => row[c] ?? [])),
    });
  }
}

const isBlock = (tag: Tag): boolean =>
  tag.type === 'L' ||
  tag.type === 'Table' ||
  TEXT.has(tag.type) ||
  TITLE.test(tag.type) ||
  tag.children.some((child) => typeof child !== 'number' && isBlock(child));

const marksOf = (tag: Tag): number[] =>
  tag.children.flatMap((child) => (typeof child === 'number' ? [child] : marksOf(child)));

/**
 * The parts of a page that its tags give, and the text that they leave out. `undefined` when they
 * leave out too much of it to be trusted.
 *
 * @internal
 */
export function readTagged(
  page: PageContent,
): { readonly blocks: Block[]; readonly rest: Segment[] } | undefined {
  const reader = new Reader(page.segments);
  reader.read(page.tags);
  const length = (pieces: readonly Piece[]): number =>
    pieces.reduce((sum, { text }) => sum + text.length, 0);
  const all = page.segments.flatMap(({ pieces }) => pieces);
  const left = all.filter(({ mark }) => mark < 0 || !reader.used(mark));
  const content = ({ artifact }: Piece): boolean => !artifact;
  if (length(left.filter(content)) > 0.15 * length(all.filter(content))) return undefined;
  const lost = new Set(left);
  const rest = page.segments
    .map((segment) => ({ ...segment, pieces: segment.pieces.filter((piece) => lost.has(piece)) }))
    .filter(({ pieces }) => pieces.length > 0);
  return { blocks: reader.blocks, rest };
}
