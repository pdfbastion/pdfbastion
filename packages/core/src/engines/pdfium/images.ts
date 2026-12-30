/**
 * Image extraction with PDFium (`extractImages()`). A gray or RGB JPEG is returned byte for byte;
 * every other image is decoded by PDFium (any filter and color space it reads: CMYK, Lab,
 * indexed, JPEG 2000, JBIG2, CCITT…) at its own resolution and encoded as PNG. Masks are not
 * applied: PDFium decodes the image samples only. An image drawn several times, on one page or
 * many, is returned once.
 */
import type { WrappedPdfiumModule } from '@embedpdf/pdfium';

import type { EngineAdapter } from '../../api/plugin.ts';
import type { OutputFile } from '../../api/results.ts';
import { PdfBastionError } from '../../errors.ts';
import { encodeImage, type RgbaImage } from '../image/codecs.ts';
import { MAX_PIXELS } from '../image/limits.ts';
import type { ImageFilesOptions } from '../../runtime/execute.ts';
import { resolvePages } from '../../runtime/pages.ts';
import { live, loaded, type PdfiumDocument } from './adapter.ts';
import type { WarningCode } from '../../warnings.ts';

// fpdf_edit.h
const FPDF_PAGEOBJ_IMAGE = 3;
const FPDF_PAGEOBJ_FORM = 5;
const FPDF_COLORSPACE_DEVICEGRAY = 1;
const FPDF_COLORSPACE_DEVICERGB = 2;
const FPDF_COLORSPACE_CALGRAY = 4;
const FPDF_COLORSPACE_CALRGB = 5;
const FPDF_COLORSPACE_ICCBASED = 7;
// fpdfview.h
const FPDFBitmap_Gray = 1;
const FPDFBitmap_BGR = 2;
const FPDFBitmap_BGRx = 3;
const FPDFBitmap_BGRA = 4;
/** Form XObjects nest; stop at this depth. */
const MAX_FORM_DEPTH = 32;

/** Image objects of a page, form XObjects included. */
function imageObjects(m: WrappedPdfiumModule, page: number): number[] {
  const out: number[] = [];
  const visit = (count: number, get: (i: number) => number, depth: number): void => {
    for (let i = 0; i < count; i++) {
      const object = get(i);
      if (!object) continue;
      const type = m.FPDFPageObj_GetType(object);
      if (type === FPDF_PAGEOBJ_IMAGE) out.push(object);
      else if (type === FPDF_PAGEOBJ_FORM && depth < MAX_FORM_DEPTH) {
        visit(
          m.FPDFFormObj_CountObjects(object),
          (j) => m.FPDFFormObj_GetObject(object, j),
          depth + 1,
        );
      }
    }
  };
  visit(m.FPDFPage_CountObjects(page), (i) => m.FPDFPage_GetObject(page, i), 0);
  return out;
}

/** Whether an object of a page is an image, or a form that holds one. @internal */
export function hasImage(m: WrappedPdfiumModule, object: number, depth = 0): boolean {
  const type = m.FPDFPageObj_GetType(object);
  if (type === FPDF_PAGEOBJ_IMAGE) return true;
  if (type !== FPDF_PAGEOBJ_FORM || depth >= MAX_FORM_DEPTH) return false;
  for (let i = 0; i < m.FPDFFormObj_CountObjects(object); i += 1) {
    const child = m.FPDFFormObj_GetObject(object, i);
    if (child && hasImage(m, child, depth + 1)) return true;
  }
  return false;
}

/** Reads `size` bytes PDFium writes through `write(buffer, size)`. */
function readBuffer(
  m: WrappedPdfiumModule,
  size: number,
  write: (buffer: number, size: number) => number,
): Uint8Array<ArrayBuffer> {
  if (size <= 0) return new Uint8Array(0);
  const buffer = m.pdfium.wasmExports.malloc(size);
  try {
    const written = write(buffer, size);
    return m.pdfium.HEAPU8.slice(buffer, buffer + Math.min(size, written));
  } finally {
    m.pdfium.wasmExports.free(buffer);
  }
}

function filters(m: WrappedPdfiumModule, object: number): string[] {
  const out: string[] = [];
  for (let i = 0; i < m.FPDFImageObj_GetImageFilterCount(object); i++) {
    const size = m.FPDFImageObj_GetImageFilter(object, i, 0, 0);
    const bytes = readBuffer(m, size, (buffer, length) =>
      m.FPDFImageObj_GetImageFilter(object, i, buffer, length),
    );
    out.push(String.fromCharCode(...bytes).replace(/\0+$/, ''));
  }
  return out;
}

interface Metadata {
  readonly width: number;
  readonly height: number;
  readonly bitsPerPixel: number;
  readonly colorSpace: number;
  /** Pixels per inch on the page. */
  readonly dpi: readonly [horizontal: number, vertical: number];
}

/** `FPDF_IMAGEOBJ_METADATA`: width, height, dpi ×2, bits per pixel, color space, mcid. */
function metadata(m: WrappedPdfiumModule, page: number, object: number): Metadata | undefined {
  const memory = m.pdfium.wasmExports.malloc(28);
  try {
    if (!m.FPDFImageObj_GetImageMetadata(object, page, memory)) return undefined;
    return {
      width: m.pdfium.getValue(memory, 'i32') >>> 0,
      height: m.pdfium.getValue(memory + 4, 'i32') >>> 0,
      bitsPerPixel: m.pdfium.getValue(memory + 16, 'i32') >>> 0,
      colorSpace: m.pdfium.getValue(memory + 20, 'i32'),
      dpi: [m.pdfium.getValue(memory + 8, 'float'), m.pdfium.getValue(memory + 12, 'float')],
    };
  } finally {
    m.pdfium.wasmExports.free(memory);
  }
}

/**
 * Resolution of a scanned page: that of its largest picture, when pictures cover at least half of
 * the page. `undefined` for other pages. 0-based `index`.
 *
 * @internal
 */
export function scanDpi(doc: PdfiumDocument, index: number): number | undefined {
  const m = loaded();
  const page = m.FPDF_LoadPage(live(doc), index);
  if (!page) return undefined;
  try {
    let total = 0;
    let largest = 0;
    let dpi: number | undefined;
    for (const object of imageObjects(m, page)) {
      const info = metadata(m, page, object);
      if (!info || !(info.dpi[0] > 0 && info.dpi[1] > 0)) continue;
      const area = (info.width / info.dpi[0]) * (info.height / info.dpi[1]) * 72 * 72;
      total += area;
      if (area <= largest) continue;
      largest = area;
      dpi = Math.max(...info.dpi);
    }
    return total >= (m.FPDF_GetPageWidthF(page) * m.FPDF_GetPageHeightF(page)) / 2
      ? dpi
      : undefined;
  } finally {
    m.FPDF_ClosePage(page);
  }
}

/** A JPEG any image viewer shows as the PDF does: gray or RGB, 8 bits per sample. */
function plainJpeg(info: Metadata, imageFilters: readonly string[]): boolean {
  if (imageFilters.length !== 1 || imageFilters[0] !== 'DCTDecode') return false;
  switch (info.colorSpace) {
    case FPDF_COLORSPACE_DEVICEGRAY:
    case FPDF_COLORSPACE_CALGRAY:
      return info.bitsPerPixel === 8;
    case FPDF_COLORSPACE_DEVICERGB:
    case FPDF_COLORSPACE_CALRGB:
      return info.bitsPerPixel === 24;
    case FPDF_COLORSPACE_ICCBASED:
      return info.bitsPerPixel === 8 || info.bitsPerPixel === 24;
    default:
      return false;
  }
}

/** The image's samples decoded by PDFium, as RGBA; `undefined` when PDFium cannot decode it. */
function decoded(m: WrappedPdfiumModule, object: number): RgbaImage | undefined {
  const bitmap = m.FPDFImageObj_GetBitmap(object);
  if (!bitmap) return undefined;
  try {
    const width = m.FPDFBitmap_GetWidth(bitmap);
    const height = m.FPDFBitmap_GetHeight(bitmap);
    const stride = m.FPDFBitmap_GetStride(bitmap);
    const format = m.FPDFBitmap_GetFormat(bitmap);
    const channels =
      format === FPDFBitmap_Gray
        ? 1
        : format === FPDFBitmap_BGR
          ? 3
          : format === FPDFBitmap_BGRx || format === FPDFBitmap_BGRA
            ? 4
            : 0;
    if (channels === 0 || width <= 0 || height <= 0) return undefined;
    const heap = m.pdfium.HEAPU8;
    const buffer = m.FPDFBitmap_GetBuffer(bitmap);
    const data = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++) {
      let from = buffer + y * stride;
      let to = y * width * 4;
      for (let x = 0; x < width; x++, from += channels, to += 4) {
        if (channels === 1) {
          const v = heap[from] ?? 0;
          data[to] = v;
          data[to + 1] = v;
          data[to + 2] = v;
          data[to + 3] = 255;
        } else {
          data[to] = heap[from + 2] ?? 0;
          data[to + 1] = heap[from + 1] ?? 0;
          data[to + 2] = heap[from] ?? 0;
          data[to + 3] = format === FPDFBitmap_BGRA ? (heap[from + 3] ?? 255) : 255;
        }
      }
    }
    return { data, width, height };
  } finally {
    m.FPDFBitmap_Destroy(bitmap);
  }
}

async function digest(parts: readonly (Uint8Array | string)[]): Promise<string> {
  const encoder = new TextEncoder();
  const chunks = parts.map((part) => (typeof part === 'string' ? encoder.encode(part) : part));
  const joined = new Uint8Array(chunks.reduce((sum, chunk) => sum + chunk.length + 1, 0));
  let offset = 0;
  for (const chunk of chunks) {
    joined.set(chunk, offset);
    offset += chunk.length + 1;
  }
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', joined));
  return Array.from(hash, (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * The images of the selected pages, named `page-<n>-image-<k>` after the first page they appear
 * on. Images below `minSize` pixels on either side are skipped; so is an image PDFium cannot
 * decode, reported through `warn`.
 *
 * @internal
 */
export async function extractImages(
  engine: EngineAdapter,
  engineDoc: unknown,
  options: ImageFilesOptions,
  check: () => void,
  warn: (code: WarningCode, message: string, page?: number) => void,
): Promise<OutputFile[]> {
  if (engine.id !== 'pdfium') {
    throw new PdfBastionError('INTERNAL', `The "${engine.id}" engine cannot extract images.`);
  }
  const doc = engineDoc as PdfiumDocument;
  const indexes = [...new Set(resolvePages(options.pages ?? 'all', engine.pageCount(doc)))].sort(
    (a, b) => a - b,
  );
  const minSize = options.minSize ?? 0;
  const m = loaded();
  const files: OutputFile[] = [];
  const seen = new Set<string>();
  for (const index of indexes) {
    check();
    const page = m.FPDF_LoadPage(live(doc), index);
    if (!page) {
      throw new PdfBastionError('CORRUPT_FILE', `Page ${index + 1} cannot be read.`, {
        details: { page: index + 1 },
      });
    }
    try {
      let count = 0;
      for (const object of imageObjects(m, page)) {
        check();
        const info = metadata(m, page, object);
        if (!info || info.width < minSize || info.height < minSize) continue;
        const imageFilters = filters(m, object);
        const raw = readBuffer(m, m.FPDFImageObj_GetImageDataRaw(object, 0, 0), (buffer, size) =>
          m.FPDFImageObj_GetImageDataRaw(object, buffer, size),
        );
        const key = await digest([
          raw,
          imageFilters.join('/'),
          `${info.width}x${info.height}x${info.bitsPerPixel}x${info.colorSpace}`,
        ]);
        if (seen.has(key)) continue;
        seen.add(key);
        const base = `page-${index + 1}-image-${count + 1}`;
        if (plainJpeg(info, imageFilters)) {
          files.push({ name: `${base}.jpg`, bytes: raw, mimeType: 'image/jpeg' });
          count++;
          continue;
        }
        if (info.width * info.height > MAX_PIXELS) {
          warn(
            'IMAGE_NOT_EXTRACTED',
            `An image of ${info.width}×${info.height} pixels is above the decoding limit.`,
            index + 1,
          );
          continue;
        }
        const image = decoded(m, object);
        if (!image) {
          warn('IMAGE_NOT_EXTRACTED', 'An image could not be decoded.', index + 1);
          continue;
        }
        files.push({
          name: `${base}.png`,
          bytes: await encodeImage(image, 'png', 100),
          mimeType: 'image/png',
        });
        count++;
      }
    } finally {
      m.FPDF_ClosePage(page);
    }
  }
  return files;
}
