/**
 * `fromText` and `fromMarkdown`: a document from a text.
 */
import type { StandardFont } from '../../../api/operations.ts';
import type { OperationContext } from '../../../api/plugin.ts';
import { getConfig } from '../../../config.ts';
import { PdfBastionError } from '../../../errors.ts';
import type { CoreArgs, JsonBookmark } from '../../../operations/core-schemas.ts';
import { marginSides, pageSizePoints } from '../../page-sizes.ts';
import type { PdfLibDocument } from '../document.ts';
import { type LoadedFont, loadFont } from '../draw.ts';
import { type EmbeddedImage, embedImageInput } from '../images.ts';
import { setBookmarks } from '../structure.ts';
import { imagesOf } from './blocks.ts';
import { checkRoom, type Fonts, type Heading, type Layout, Writer } from './writer.ts';

type Context = OperationContext<PdfLibDocument>;
type Operation = 'fromText' | 'fromMarkdown';
type Options = Omit<CoreArgs<'fromText'>, 'font'>;

const MARGIN = 56;
const FONT_SIZE = 11;

// ─── characters ────────────────────────────────────────────────────────────────────────────

type Ranges = readonly (readonly [number, number])[];

/**
 * Scripts whose letters change shape or order: Hebrew, Arabic and their neighbors, those of India,
 * Thai, Lao, Tibetan, Burmese and Khmer. Written letter by letter, they cannot be read.
 */
const COMPLEX: Ranges = [
  [0x0590, 0x109f],
  [0x1780, 0x17ff],
  [0xfb1d, 0xfdff],
  [0xfe70, 0xfefe],
  [0x10800, 0x11fff],
];

/** Characters that show nothing: control characters, joiners, marks of direction and variants. */
const INVISIBLE: Ranges = [
  [0x0000, 0x001f],
  [0x007f, 0x009f],
  [0x00ad, 0x00ad],
  [0x200b, 0x200f],
  [0x202a, 0x202e],
  [0x2060, 0x206f],
  [0xfe00, 0xfe0f],
  [0xfeff, 0xfeff],
];

const within = (code: number, ranges: Ranges): boolean =>
  ranges.some(([from, to]) => code >= from && code <= to);

/** What to write when a font lacks one of these, with the same meaning. */
const SIMILAR: Readonly<Record<string, string>> = {
  '\u2002': ' ',
  '\u2003': ' ',
  '\u2007': '\u00a0',
  '\u2009': ' ',
  '\u200a': ' ',
  '\u202f': '\u00a0',
  '\u205f': ' ',
  '\u3000': ' ',
  '\u2010': '-',
  '\u2011': '-',
  '\u2012': '-',
  '\u2015': '\u2014',
  '\u2212': '-',
  '\u2032': "'",
  '\u2033': '"',
};

const describe = (char: string): string =>
  `"${char}" (U+${(char.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, '0')})`;

/** Writes texts as fonts can, and remembers what they cannot. */
class Characters {
  readonly #replace: boolean;
  readonly #op: Operation;
  readonly #missing = new Set<string>();

  constructor(op: Operation, missing: 'error' | 'replace' | undefined) {
    this.#op = op;
    this.#replace = missing === 'replace';
  }

  readonly clean = (text: string, { characters, standard }: LoadedFont): string => {
    const has = (value: string): boolean => characters.has(value.codePointAt(0) ?? 0);
    let out = '';
    for (const char of text.replace(/\t/g, '    ')) {
      const code = char.codePointAt(0) ?? 0;
      const similar = SIMILAR[char];
      const complex = code >= 0x590 && within(code, COMPLEX);
      if (within(code, INVISIBLE)) continue;
      if (has(char) && !complex) {
        out += char;
      } else if (similar !== undefined && has(similar)) {
        out += similar;
      } else if (this.#replace) {
        this.#missing.add(char);
        if (has('?')) out += '?';
      } else {
        throw this.#error(char, complex, standard);
      }
    }
    return out;
  };

  #error(char: string, complex: boolean, standard: boolean): PdfBastionError {
    const why = complex
      ? 'belongs to a script that the library cannot write yet'
      : standard
        ? 'is not in the standard PDF fonts, which only cover Windows-1252: give a font file that has it'
        : 'is not in the font';
    return new PdfBastionError(
      'INVALID_ARGUMENT',
      `${this.#op}(): ${describe(char)} ${why}. missingCharacters: 'replace' writes "?" instead.`,
      { details: { character: char, codePoint: char.codePointAt(0) } },
    );
  }

  warn(ctx: Context): void {
    if (this.#missing.size === 0) return;
    const shown = [...this.#missing].slice(0, 10).map(describe).join(', ');
    const more = this.#missing.size > 10 ? ` and ${this.#missing.size - 10} more` : '';
    ctx.warn(
      'CHARACTERS_REPLACED',
      `Some characters cannot be written, and were replaced by "?": ${shown}${more}.`,
    );
  }
}

// ─── pages ─────────────────────────────────────────────────────────────────────────────────

/** Files are in UTF-8, or in UTF-16 when their first bytes say so. */
function decode(bytes: Uint8Array): string {
  const [a, b] = bytes;
  const encoding =
    a === 0xff && b === 0xfe ? 'utf-16le' : a === 0xfe && b === 0xff ? 'utf-16be' : 'utf-8';
  try {
    return new TextDecoder(encoding, { fatal: true }).decode(bytes);
  } catch (cause) {
    throw new PdfBastionError(
      'INVALID_INPUT',
      'The text is not in UTF-8: save the file in this encoding first.',
      { cause },
    );
  }
}

/** Thrown to stop in the middle of a block; the executor then reports the abort. */
class Stopped extends Error {}

function layoutOf(
  ctx: Context,
  options: Options,
  fonts: Fonts,
  images: ReadonlyMap<string, EmbeddedImage>,
  clean: Layout['clean'],
): Layout {
  const [width, height] = pageSizePoints(options.pageSize ?? 'A4');
  const { maxPages } = getConfig().limits;
  const layout: Layout = {
    width,
    height,
    margin: marginSides(options.margin ?? MARGIN),
    fontSize: options.fontSize ?? FONT_SIZE,
    fonts,
    images,
    clean,
    onPage: (count) => {
      if (ctx.signal.aborted) throw new Stopped();
      if (count < maxPages) return;
      throw new PdfBastionError(
        'LIMIT_EXCEEDED',
        `The text needs more pages than limits.maxPages (${maxPages}).`,
        { details: { limit: 'maxPages', max: maxPages } },
      );
    },
  };
  checkRoom(layout);
  return layout;
}

/** Lay out piece by piece, so that a run on the calling thread can be stopped. */
async function write<T>(
  ctx: Context,
  layout: Layout,
  pieces: readonly T[],
  each: (writer: Writer, piece: T) => void,
): Promise<Writer | undefined> {
  const writer = new Writer(ctx.doc.pdf, layout);
  try {
    for (const [index, piece] of pieces.entries()) {
      each(writer, piece);
      if (index % 200 !== 199) continue;
      ctx.progress(index / pieces.length);
      await new Promise((resolve) => setTimeout(resolve));
      if (ctx.signal.aborted) return undefined;
    }
  } catch (error) {
    if (error instanceof Stopped) return undefined;
    throw error;
  }
  writer.finish();
  return writer;
}

// ─── operations ────────────────────────────────────────────────────────────────────────────

/** Tabs go to the next multiple of 8 characters, as in a terminal. */
function expandTabs(line: string): string {
  if (!line.includes('\t')) return line;
  let out = '';
  for (const char of line) out += char === '\t' ? ' '.repeat(8 - (out.length % 8)) : char;
  return out;
}

/** @internal */
export async function fromText(ctx: Context, args: CoreArgs<'fromText'>): Promise<void> {
  const text = decode(await ctx.readInput(args.source));
  const font = await loadFont(ctx, args.font);
  const characters = new Characters('fromText', args.missingCharacters);
  const fonts = { regular: font, bold: font, italic: font, boldItalic: font, code: font };
  const layout = layoutOf(ctx, args, fonts, new Map(), characters.clean);

  type Piece = { readonly line: string } | 'page';
  const pages = text.replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\f');
  const pieces = pages.flatMap((page, index): Piece[] => [
    ...(index === 0 ? [] : ['page' as const]),
    ...page.split('\n').map((line) => ({ line: expandTabs(line) })),
  ]);
  const writer = await write<Piece>(ctx, layout, pieces, (to, piece) => {
    if (piece === 'page') to.newPage();
    else to.plainLine(piece.line);
  });
  if (writer) characters.warn(ctx);
}

async function markdownFonts(
  ctx: Context,
  fonts: CoreArgs<'fromMarkdown'>['fonts'],
): Promise<Fonts> {
  const load = (font: StandardFont | { $input: string }): Promise<LoadedFont> =>
    loadFont(ctx, typeof font === 'string' ? font : { file: font });
  if (!fonts) {
    return {
      regular: await load('Helvetica'),
      bold: await load('Helvetica-Bold'),
      italic: await load('Helvetica-Oblique'),
      boldItalic: await load('Helvetica-BoldOblique'),
      code: await load('Courier'),
    };
  }
  const { regular, bold = regular, italic = regular } = fonts;
  return {
    regular: await load(regular),
    bold: await load(bold),
    italic: await load(italic),
    boldItalic: await load(fonts.boldItalic ?? fonts.bold ?? italic),
    code: await load(fonts.code ?? regular),
  };
}

/** Bookmarks inside each other, as the levels of the headings say. */
function outline(headings: readonly Heading[]): JsonBookmark[] {
  type Open = JsonBookmark & { children: Open[] };
  const roots: Open[] = [];
  const open: { level: number; item: Open }[] = [];
  for (const { title, level, page } of headings) {
    if (title === '') continue;
    const item: Open = { title, page, children: [] };
    while ((open.at(-1)?.level ?? 0) >= level) open.pop();
    (open.at(-1)?.item.children ?? roots).push(item);
    open.push({ level, item });
  }
  return roots;
}

/** @internal */
export async function fromMarkdown(ctx: Context, args: CoreArgs<'fromMarkdown'>): Promise<void> {
  const text = decode(await ctx.readInput(args.source));
  const { parseMarkdown } = await import('./markdown.ts');
  const { blocks, hasHtml } = parseMarkdown(text);

  const images = new Map<string, EmbeddedImage>();
  const left: string[] = [];
  for (const address of imagesOf(blocks)) {
    if (ctx.signal.aborted) return;
    const ref =
      args.images && Object.hasOwn(args.images, address) ? args.images[address] : undefined;
    if (!ref) {
      left.push(address);
      continue;
    }
    const source = { label: `The image "${address}"`, details: { image: address } };
    images.set(address, await embedImageInput(ctx, ref, source));
  }

  const characters = new Characters('fromMarkdown', args.missingCharacters);
  const fonts = await markdownFonts(ctx, args.fonts);
  const layout = layoutOf(ctx, args, fonts, images, characters.clean);
  const writer = await write(ctx, layout, blocks, (to, block) => {
    to.block(block);
  });
  if (!writer) return;
  if (args.bookmarks !== false) setBookmarks(ctx.doc.pdf, outline(writer.headings));

  characters.warn(ctx);
  if (hasHtml) {
    ctx.warn('HTML_IGNORED', 'The Markdown text holds HTML, which was left out.');
  }
  if (left.length > 0) {
    const shown = left.slice(0, 5).map((address) => `"${address.slice(0, 100)}"`);
    ctx.warn(
      'IMAGE_NOT_INCLUDED',
      `Some images were not given in images, and their text was written instead: ${shown.join(', ')}${left.length > 5 ? ` and ${left.length - 5} more` : ''}.`,
    );
  }
}
