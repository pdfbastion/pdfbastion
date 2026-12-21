/** `fromSVG`: a one-page document from an SVG drawing, which stays a drawing. */
import type { StandardFont } from '../../../api/operations.ts';
import type { OperationContext } from '../../../api/plugin.ts';
import { PdfBastionError } from '../../../errors.ts';
import type { CoreArgs } from '../../../operations/core-schemas.ts';
import { elements, parseXml, type XmlElement } from '../../../runtime/xml.ts';
import type { PdfLibDocument } from '../document.ts';
import { type LoadedFont, loadFont } from '../draw.ts';
import { placeOnPage } from '../from-images.ts';
import { embedImage, type EmbeddedImage, embedImageInput, POINTS_PER_PIXEL } from '../images.ts';
import { Characters, decodeText } from '../text/characters.ts';
import { SvgRenderer } from './render.ts';
import type { Style } from './style.ts';
import { rectText, Surface } from './surface.ts';

type Context = OperationContext<PdfLibDocument>;
type Args = CoreArgs<'fromSVG'>;

/** Readers refuse pages larger than this, in points. */
const MAX_SIDE = 14_400;
const STOPPED = new Error('stopped');

/** @internal */
export function parseSvg(bytes: Uint8Array): XmlElement {
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
    throw new PdfBastionError(
      'INVALID_INPUT',
      'The SVG is compressed (.svgz): decompress it first, with gunzip for example.',
    );
  }
  const root = parseXml(decodeText(bytes, 'The SVG'), {
    label: 'The SVG',
    code: 'INVALID_INPUT',
    skipDoctype: true,
    // `xlink:href`, under any prefix, and `xml:space`; not what drawing programs keep for themselves.
    keepAttribute: (prefix, name) => prefix === 'xml' || name === 'href',
  });
  if (root.name !== 'svg') {
    throw new PdfBastionError(
      'INVALID_INPUT',
      `The file is not an SVG: it starts with <${root.name}>.`,
    );
  }
  return root;
}

/** The addresses of the images of a drawing that are not in it. @internal */
export function imagesOfSvg(root: XmlElement): Set<string> {
  const out = new Set<string>();
  const walk = (element: XmlElement): void => {
    const href = element.name === 'image' ? element.attributes.get('href')?.trim() : undefined;
    if (href !== undefined && href !== '' && !/^data:/i.test(href)) out.add(href);
    for (const child of elements(element)) walk(child);
  };
  walk(root);
  return out;
}

/** The bytes of a `data:` address, and `undefined` for one that cannot be read. */
function dataBytes(address: string): Uint8Array | undefined {
  const match = /^data:([^,]*),([\s\S]*)$/i.exec(address);
  if (!match) return undefined;
  try {
    const text = decodeURIComponent(match[2] ?? '');
    if (!/;\s*base64\s*$/i.test(match[1] ?? '')) return new TextEncoder().encode(text);
    return Uint8Array.from(atob(text.replace(/\s+/g, '')), (char) => char.charCodeAt(0));
  } catch {
    return undefined;
  }
}

type Face = 'regular' | 'bold' | 'italic' | 'boldItalic';

const STANDARD: Readonly<Record<'sans' | 'serif' | 'mono', Readonly<Record<Face, StandardFont>>>> =
  {
    sans: {
      regular: 'Helvetica',
      bold: 'Helvetica-Bold',
      italic: 'Helvetica-Oblique',
      boldItalic: 'Helvetica-BoldOblique',
    },
    serif: {
      regular: 'Times-Roman',
      bold: 'Times-Bold',
      italic: 'Times-Italic',
      boldItalic: 'Times-BoldItalic',
    },
    mono: {
      regular: 'Courier',
      bold: 'Courier-Bold',
      italic: 'Courier-Oblique',
      boldItalic: 'Courier-BoldOblique',
    },
  };

/** The standard font closest to the first family that says what it looks like. */
function familyOf(value: string | undefined): 'sans' | 'serif' | 'mono' {
  for (const family of (value ?? '').toLowerCase().split(',')) {
    if (/mono|courier|consolas|menlo|monaco|\bcode\b/.test(family)) return 'mono';
    if (/sans|arial|helvetica|verdana|roboto|inter\b|system-ui/.test(family)) return 'sans';
    if (/serif|times|georgia|garamond|palatino|cambria|\broman\b/.test(family)) return 'serif';
  }
  // Browsers write with serifs when no font is named.
  return value === undefined ? 'serif' : 'sans';
}

function faceOf(style: Style): Face {
  const weight = style.get('font-weight') ?? 'normal';
  const bold = /^bold/.test(weight) || Number(weight) >= 600;
  const italic = /^(?:italic|oblique)/.test(style.get('font-style') ?? '');
  return bold ? (italic ? 'boldItalic' : 'bold') : italic ? 'italic' : 'regular';
}

function fontOf(ctx: Context, fonts: Args['fonts'], style: Style): Promise<LoadedFont> {
  const face = faceOf(style);
  const family = familyOf(style.get('font-family'));
  if (!fonts) return loadFont(ctx, STANDARD[family][face]);
  const { regular, bold = regular, italic = regular } = fonts;
  const own = { regular, bold, italic, boldItalic: fonts.boldItalic ?? fonts.bold ?? italic }[face];
  const file = family === 'mono' && fonts.code !== undefined ? fonts.code : own;
  return loadFont(ctx, { file });
}

/** @internal */
export async function fromSVG(ctx: Context, args: Args): Promise<void> {
  const { pdf } = ctx.doc;
  const root = parseSvg(await ctx.readInput(args.source));
  const characters = new Characters('fromSVG', args.missingCharacters);
  const left = new Set<string>();
  const images = new Map<string, Promise<EmbeddedImage | undefined>>();

  const load = async (address: string): Promise<EmbeddedImage | undefined> => {
    const given =
      args.images && Object.hasOwn(args.images, address) ? args.images[address] : undefined;
    const label = `The image "${address.slice(0, 60)}"`;
    if (given) return embedImageInput(ctx, given, { label, details: { image: address } });
    const bytes = dataBytes(address);
    if (!bytes) {
      left.add(address.slice(0, 100));
      return undefined;
    }
    try {
      return await embedImage(pdf, bytes, { label, details: {} });
    } catch (error) {
      // One picture that cannot be read does not stop the drawing, but one too large does.
      if (error instanceof PdfBastionError && error.code === 'LIMIT_EXCEEDED') throw error;
      left.add(address.slice(0, 40));
      return undefined;
    }
  };

  const renderer = new SvgRenderer(root, {
    pdf,
    font: (style) => fontOf(ctx, args.fonts, style),
    clean: characters.clean,
    image: (address) => {
      const pending = images.get(address) ?? load(address);
      images.set(address, pending);
      return pending;
    },
    pause: async () => {
      await new Promise((resolve) => setTimeout(resolve));
      if (ctx.signal.aborted) throw STOPPED;
    },
  });

  const { width, height } = renderer.size;
  const largest = Math.max(width, height) * POINTS_PER_PIXEL;
  const shrink = largest > MAX_SIDE - 200 ? (MAX_SIDE - 200) / largest : 1;
  const place = placeOnPage(args, width * shrink, height * shrink);
  const surface = new Surface(pdf);
  surface.save();
  if (place.box) {
    const [x, y, w, h] = place.box;
    surface.push(rectText({ x, y, width: w, height: h }), 'W n');
  }
  surface.transform([
    place.drawWidth / width,
    0,
    0,
    -place.drawHeight / height,
    place.x,
    place.y + place.drawHeight,
  ]);
  try {
    await renderer.draw(surface, { x: 0, y: 0, width: place.pageWidth, height: place.pageHeight });
  } catch (error) {
    if (error === STOPPED) return; // the executor reports the abort
    throw error;
  }
  surface.restore();
  surface.page([place.pageWidth, place.pageHeight]);

  characters.warn(ctx);
  if (renderer.skipped.size > 0) {
    ctx.warn(
      'SVG_PARTS_IGNORED',
      `Some parts of the SVG cannot be drawn, and were left out: ${[...renderer.skipped].join(', ')}.`,
    );
  }
  if (left.size > 0) {
    const shown = [...left].slice(0, 5).map((address) => `"${address}"`);
    ctx.warn(
      'IMAGE_NOT_INCLUDED',
      `Some images of the SVG were not given in images, or cannot be read: ${shown.join(', ')}${left.size > 5 ? ` and ${left.size - 5} more` : ''}.`,
    );
  }
}
