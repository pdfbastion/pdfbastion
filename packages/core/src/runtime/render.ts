/**
 * The `images` output (`toImages()`): render pages with PDFium, put them on the background and
 * encode them. Loaded on first use, with the codecs.
 */
import type { Color } from '../api/geometry.ts';
import type { ImageFormat, RenderedPage } from '../api/results.ts';
import { encodeImage } from '../engines/image/codecs.ts';
import { MAX_PIXELS } from '../engines/image/limits.ts';
import type { RenderCapableAdapter, RenderedBitmap } from '../engines/pdfium/adapter.ts';
import type { JsonPageSelection } from '../recipe/schema.ts';
import { resolvePages } from './pages.ts';

/** Validated `toImages()` options. @internal */
export interface ImagesOptions {
  readonly pages?: JsonPageSelection | undefined;
  readonly format?: ImageFormat | undefined;
  readonly dpi?: number | undefined;
  readonly quality?: number | undefined;
  readonly background?: Color | 'transparent' | undefined;
}

/** `#rgb`, `#rrggbb` or `#rrggbbaa` → [r, g, b, a], 0–255. @internal */
export function parseColor(color: Color): [number, number, number, number] {
  let hex = color.slice(1);
  if (hex.length === 3) hex = [...hex].map((c) => c + c).join('');
  const value = (i: number): number => Number.parseInt(hex.slice(i, i + 2), 16);
  return [value(0), value(2), value(4), hex.length === 8 ? value(6) : 255];
}

/**
 * Put a non-premultiplied RGBA bitmap over a background color ("source over"), in place.
 * A transparent background leaves the bitmap as rendered.
 *
 * @internal
 */
export function composite(bitmap: RenderedBitmap, background: Color | 'transparent'): void {
  if (background === 'transparent') return;
  const [br, bg, bb, ba] = parseColor(background);
  const data = bitmap.data;
  for (let i = 0; i < data.length; i += 4) {
    const sa = data[i + 3] ?? 0;
    if (sa === 255) continue;
    const s = sa / 255;
    const b = (ba / 255) * (1 - s);
    const a = s + b;
    if (a === 0) {
      data[i] = 0;
      data[i + 1] = 0;
      data[i + 2] = 0;
      data[i + 3] = 0;
      continue;
    }
    data[i] = ((data[i] ?? 0) * s + br * b) / a;
    data[i + 1] = ((data[i + 1] ?? 0) * s + bg * b) / a;
    data[i + 2] = ((data[i + 2] ?? 0) * s + bb * b) / a;
    data[i + 3] = a * 255;
  }
}

/** @internal */
export async function renderImages<D>(
  engine: RenderCapableAdapter<D>,
  doc: D,
  options: ImagesOptions,
  check: () => void,
): Promise<RenderedPage[]> {
  const format = options.format ?? 'png';
  const scale = (options.dpi ?? 144) / 72;
  const quality = options.quality ?? 85;
  const background = options.background ?? '#ffffff';
  // JPEG has no alpha: a translucent background is itself put over white.
  const overWhite =
    format === 'jpeg' && background !== 'transparent' && parseColor(background)[3] !== 255;
  const indexes = resolvePages(options.pages ?? 'all', engine.pageCount(doc));
  const pages: RenderedPage[] = [];
  for (const index of indexes) {
    check();
    const bitmap = engine.renderPage(doc, index, scale, MAX_PIXELS);
    composite(bitmap, background);
    if (overWhite) composite(bitmap, '#ffffff');
    check();
    const bytes = await encodeImage(bitmap, format, quality);
    pages.push({
      page: index + 1,
      bytes,
      mimeType: `image/${format}`,
      width: bitmap.width,
      height: bitmap.height,
    });
  }
  return pages;
}
