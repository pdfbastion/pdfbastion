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
import { Characters, decodeText } from './characters.ts';
import { checkRoom, type Fonts, type Heading, type Layout, Writer } from './writer.ts';

type Context = OperationContext<PdfLibDocument>;
type Options = Omit<CoreArgs<'fromText'>, 'font'>;

const MARGIN = 56;
const FONT_SIZE = 11;

// ─── pages ─────────────────────────────────────────────────────────────────────────────────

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
  const text = decodeText(await ctx.readInput(args.source));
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
  const text = decodeText(await ctx.readInput(args.source));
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
