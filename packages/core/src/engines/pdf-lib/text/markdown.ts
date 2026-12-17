// The packages that read this source need the types too.
// eslint-disable-next-line @typescript-eslint/triple-slash-reference -- an ambient module
/// <reference path="./markdown-it.d.ts" />
/**
 * Reads Markdown: CommonMark, with tables, strikethrough and task lists.
 */
import MarkdownIt, { type Token } from 'markdown-it';

import { PdfBastionError } from '../../../errors.ts';
import type { Align, Block, ListItem, Run } from './blocks.ts';

/** Quotes inside each other, and half as many lists, which count for two. */
const MAX_DEPTH = 100;

/** Addresses a link may have, as for `addLink()`. The others are written as plain text. */
const LINKS = /^(?:https?:|mailto:|tel:)/i;

/** @internal */
export interface Markdown {
  readonly blocks: readonly Block[];
  /** Whether the text holds HTML, which was left out. */
  readonly hasHtml: boolean;
}

type Style = Omit<Run, 'text' | 'lineBreak'>;
/** A run, or an image among the runs. */
type Piece = Run | { readonly image: string; readonly alternative: string };

const attribute = (token: Token, name: string): string =>
  token.attrs?.find(([key]) => key === name)?.[1] ?? '';

function isWebAddress(address: string): boolean {
  if (!LINKS.test(address)) return false;
  try {
    return new URL(address).href !== '';
  } catch {
    return false;
  }
}

/** At its limit, the parser leaves out what is deeper: fail rather than lose a part of the text. */
function checkDepth(token: Token): void {
  if (token.level < MAX_DEPTH - 2) return;
  throw new PdfBastionError(
    'INVALID_INPUT',
    'The Markdown text has too many quotes and lists inside each other.',
  );
}

class Reader {
  hasHtml = false;
  readonly #tokens: readonly Token[];
  #at = 0;

  constructor(tokens: readonly Token[]) {
    this.#tokens = tokens;
  }

  /** The blocks up to the token of type `end`, which is passed. */
  blocks(end?: string): Block[] {
    const out: Block[] = [];
    for (;;) {
      const token = this.#tokens[this.#at];
      if (!token) return out;
      this.#at += 1;
      if (token.type === end) return out;
      checkDepth(token);
      switch (token.type) {
        case 'heading_open': {
          const { runs, images } = splitImages(this.#inline());
          if (runs.length > 0)
            out.push({ type: 'heading', level: Number(token.tag.slice(1)), runs });
          out.push(...images);
          this.#at += 1; // heading_close
          break;
        }
        case 'paragraph_open':
          out.push(...paragraphs(this.#inline()));
          this.#at += 1; // paragraph_close
          break;
        case 'fence':
        case 'code_block':
          out.push({ type: 'code', text: token.content.replace(/\n$/, '') });
          break;
        case 'blockquote_open':
          out.push({ type: 'quote', blocks: this.blocks('blockquote_close') });
          break;
        case 'bullet_list_open':
          out.push(this.#list(undefined, 'bullet_list_close'));
          break;
        case 'ordered_list_open':
          out.push(this.#list(Number(attribute(token, 'start') || '1'), 'ordered_list_close'));
          break;
        case 'table_open':
          out.push(this.#table());
          break;
        case 'hr':
          out.push({ type: 'rule' });
          break;
        case 'html_block':
          // Comments are not content.
          if (token.content.replace(/<!--[\s\S]*?-->/g, '').trim() !== '') this.hasHtml = true;
          break;
        default:
          break;
      }
    }
  }

  #list(start: number | undefined, end: string): Block {
    const items: ListItem[] = [];
    let tight = true;
    for (;;) {
      const token = this.#tokens[this.#at];
      if (!token) break;
      this.#at += 1;
      if (token.type === end) break;
      if (token.type !== 'list_item_open') continue;
      checkDepth(token);
      const next = this.#tokens[this.#at];
      // The parser hides the paragraphs of a tight list.
      if (next?.type === 'paragraph_open' && !next.hidden) tight = false;
      items.push(taskItem(this.blocks('list_item_close')));
    }
    return { type: 'list', start, items, tight };
  }

  #table(): Block {
    const rows: Run[][][] = [];
    const align: Align[] = [];
    for (;;) {
      const token = this.#tokens[this.#at];
      if (!token) break;
      this.#at += 1;
      if (token.type === 'table_close') break;
      if (token.type === 'tr_open') rows.push([]);
      if (token.type !== 'th_open' && token.type !== 'td_open') continue;
      if (token.type === 'th_open') {
        const style = attribute(token, 'style');
        align.push(
          style.includes('right') ? 'right' : style.includes('center') ? 'center' : 'left',
        );
      }
      const pieces = this.#inline({ bold: token.type === 'th_open' });
      // No room for a picture in a cell: its text stands for it.
      rows
        .at(-1)
        ?.push(
          pieces.map((piece) =>
            'image' in piece ? { text: piece.alternative, italic: true } : piece,
          ),
        );
    }
    return { type: 'table', align, rows };
  }

  /** The content of the block that was just opened. */
  #inline(base: Style = {}): Piece[] {
    const token = this.#tokens[this.#at];
    if (token?.type !== 'inline') return [];
    this.#at += 1;
    const out: Piece[] = [];
    const styles: Style[] = [base];
    const style = (): Style => styles.at(-1) ?? base;
    for (const child of token.children ?? []) {
      switch (child.type) {
        case 'text':
        case 'text_special':
          if (child.content !== '') out.push({ ...style(), text: child.content });
          break;
        case 'softbreak':
          out.push({ ...style(), text: ' ' });
          break;
        case 'hardbreak':
          out.push({ text: '', lineBreak: true });
          break;
        case 'code_inline':
          out.push({ ...style(), text: child.content, code: true });
          break;
        case 'strong_open':
          styles.push({ ...style(), bold: true });
          break;
        case 'em_open':
          styles.push({ ...style(), italic: true });
          break;
        case 's_open':
          styles.push({ ...style(), strike: true });
          break;
        case 'link_open': {
          const href = attribute(child, 'href');
          styles.push(isWebAddress(href) ? { ...style(), href } : style());
          break;
        }
        case 'strong_close':
        case 'em_close':
        case 's_close':
        case 'link_close':
          styles.pop();
          break;
        case 'image':
          out.push({ image: address(attribute(child, 'src')), alternative: child.content });
          break;
        case 'html_inline':
          if (/^<br\s*\/?>$/i.test(child.content)) out.push({ text: '', lineBreak: true });
          else if (!child.content.startsWith('<!--')) this.hasHtml = true;
          break;
        default:
          break;
      }
    }
    return out;
  }
}

/** An address as it was typed: the parser encodes spaces and accents. */
function address(encoded: string): string {
  try {
    return decodeURI(encoded);
  } catch {
    return encoded;
  }
}

function splitImages(pieces: readonly Piece[]): { runs: Run[]; images: Block[] } {
  const runs: Run[] = [];
  const images: Block[] = [];
  for (const piece of pieces) {
    if ('image' in piece)
      images.push({ type: 'image', address: piece.image, text: piece.alternative });
    else runs.push(piece);
  }
  return { runs: runs.some(({ text }) => text.trim() !== '') ? runs : [], images };
}

/** A paragraph, cut where it holds an image: pictures are blocks of their own. */
function paragraphs(pieces: readonly Piece[]): Block[] {
  const out: Block[] = [];
  let runs: Run[] = [];
  const flush = (): void => {
    if (runs.some(({ text }) => text.trim() !== '')) out.push({ type: 'paragraph', runs });
    runs = [];
  };
  for (const piece of pieces) {
    if ('image' in piece) {
      flush();
      out.push({ type: 'image', address: piece.image, text: piece.alternative });
    } else {
      runs.push(piece);
    }
  }
  flush();
  return out;
}

/** `[x] Done`: the mark is taken out of the text. */
function taskItem(blocks: readonly Block[]): ListItem {
  const [first, ...others] = blocks;
  const [run, ...runs] = first?.type === 'paragraph' ? first.runs : [];
  const mark = run && !run.code && !run.href ? /^\[([ xX])\] +(?=\S)/.exec(run.text) : null;
  if (!run || !mark) return { blocks };
  const rest: Run = { ...run, text: run.text.slice(mark[0].length) };
  return {
    done: mark[1] !== ' ',
    blocks: [{ type: 'paragraph', runs: [rest, ...runs] }, ...others],
  };
}

/** @internal */
export function parseMarkdown(text: string): Markdown {
  const parser = new MarkdownIt({ html: true, maxNesting: MAX_DEPTH });
  const reader = new Reader(parser.parse(text, {}));
  const blocks = reader.blocks();
  return { blocks, hasHtml: reader.hasHtml };
}
