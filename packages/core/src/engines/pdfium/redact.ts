/**
 * True redaction of page content with PDFium (spec §4.7, step 13). Inside each box:
 *
 * - text glyphs are removed from the content streams, form XObjects included
 *   (`EPDFText_RedactInRect`, see docs/engines.md);
 * - image pixels are painted with the fill color and the image is written back, so the hidden
 *   pixels are gone from the file;
 * - every path or shading that overlaps the box is removed whole;
 * - a filled rectangle, with an optional text, is drawn over the box.
 */
import type { WrappedPdfiumModule } from '@embedpdf/pdfium';

import type { Rect } from '../../api/geometry.ts';
import { PdfBastionError } from '../../errors.ts';
import type { TextMatcher } from '../../runtime/text-pattern.ts';
import { live, loaded, type PdfiumDocument } from './adapter.ts';
import {
  charBox,
  charLine,
  isInvisible,
  lineBand,
  lineBox,
  matchBoxes,
  publicMapping,
  type UserBox,
} from './text.ts';

// fpdf_edit.h
const FPDF_PAGEOBJ_TEXT = 1;
const FPDF_PAGEOBJ_PATH = 2;
const FPDF_PAGEOBJ_IMAGE = 3;
const FPDF_PAGEOBJ_SHADING = 4;
const FPDF_PAGEOBJ_FORM = 5;
const FPDF_FILLMODE_WINDING = 2;
// fpdfview.h
const FPDFBitmap_Gray = 1;
const FPDFBitmap_BGR = 2;
const FPDFBitmap_BGRx = 3;
const FPDFBitmap_BGRA = 4;
const MAX_FORM_DEPTH = 32;
/** Matched text gets this margin, in points, so glyph edges are inside the box. */
const TEXT_MARGIN = 0.5;
/** Larger images are not decoded (decompression bombs); they are removed when touched. */
const MAX_IMAGE_PIXELS = 50_000_000;

/** What to redact on one page. @internal */
export interface PageRedaction {
  /** 0-based page index. */
  readonly index: number;
  /** Areas in the public frame. */
  readonly areas: readonly Rect[];
}

/** @internal */
export interface RedactPlan {
  readonly pages: readonly PageRedaction[];
  /** What to find in the text of every page. */
  readonly matchers: readonly TextMatcher[];
  /** Fill color, 0–255. */
  readonly fill: readonly [number, number, number];
  readonly overlayText?: string | undefined;
}

/** @internal */
export interface RedactReport {
  /** Boxes drawn, over all pages. */
  readonly boxes: number;
  /** 1-based pages searched for text that hold images: their pixels may show text (OCR). */
  readonly pagesWithImages: readonly number[];
  /** Images too large to decode, removed instead of painted. */
  readonly imagesRemoved: number;
}

type Matrix = readonly [number, number, number, number, number, number];
const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

/** `m` then `n`: a point is mapped by `m`, then by `n`. */
function then(m: Matrix, n: Matrix): Matrix {
  return [
    m[0] * n[0] + m[1] * n[2],
    m[0] * n[1] + m[1] * n[3],
    m[2] * n[0] + m[3] * n[2],
    m[2] * n[1] + m[3] * n[3],
    m[4] * n[0] + m[5] * n[2] + n[4],
    m[4] * n[1] + m[5] * n[3] + n[5],
  ];
}

function apply(m: Matrix, x: number, y: number): [number, number] {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

function boundsOf(m: Matrix, box: UserBox): UserBox {
  const corners = [
    apply(m, box.left, box.bottom),
    apply(m, box.right, box.bottom),
    apply(m, box.left, box.top),
    apply(m, box.right, box.top),
  ];
  const xs = corners.map(([x]) => x);
  const ys = corners.map(([, y]) => y);
  return {
    left: Math.min(...xs),
    bottom: Math.min(...ys),
    right: Math.max(...xs),
    top: Math.max(...ys),
  };
}

const overlaps = (a: UserBox, b: UserBox): boolean =>
  a.left < b.right && b.left < a.right && a.bottom < b.top && b.bottom < a.top;

const inside = (box: UserBox, x: number, y: number): boolean =>
  x >= box.left && x <= box.right && y >= box.bottom && y <= box.top;

class Memory {
  readonly #m: WrappedPdfiumModule;
  readonly pointer: number;
  constructor(m: WrappedPdfiumModule, bytes: number) {
    this.#m = m;
    this.pointer = m.pdfium.wasmExports.malloc(bytes);
  }
  float(offset: number): number {
    return this.#m.pdfium.getValue(this.pointer + offset * 4, 'float');
  }
  setFloat(offset: number, value: number): void {
    this.#m.pdfium.setValue(this.pointer + offset * 4, value, 'float');
  }
  free(): void {
    this.#m.pdfium.wasmExports.free(this.pointer);
  }
}

/** Object bounds in its parent's space. */
function objectBounds(m: WrappedPdfiumModule, object: number, memory: Memory): UserBox | undefined {
  const p = memory.pointer;
  if (!m.FPDFPageObj_GetBounds(object, p, p + 4, p + 8, p + 12)) return undefined;
  return {
    left: memory.float(0),
    bottom: memory.float(1),
    right: memory.float(2),
    top: memory.float(3),
  };
}

function objectMatrix(m: WrappedPdfiumModule, object: number, memory: Memory): Matrix {
  if (!m.FPDFPageObj_GetMatrix(object, memory.pointer)) return IDENTITY;
  return [0, 1, 2, 3, 4, 5].map((i) => memory.float(i)) as unknown as Matrix;
}

/** Paints the pixels of an image under the boxes; `false` when nothing was covered. */
function paintImage(
  m: WrappedPdfiumModule,
  page: number,
  image: number,
  toPage: Matrix,
  boxes: readonly UserBox[],
  fill: readonly [number, number, number],
): 'painted' | 'untouched' | 'too-large' {
  const source = m.FPDFImageObj_GetBitmap(image);
  if (!source) return 'too-large';
  let target = 0;
  try {
    const width = m.FPDFBitmap_GetWidth(source);
    const height = m.FPDFBitmap_GetHeight(source);
    if (width * height > MAX_IMAGE_PIXELS) return 'too-large';
    const format = m.FPDFBitmap_GetFormat(source);
    const channels =
      format === FPDFBitmap_Gray
        ? 1
        : format === FPDFBitmap_BGR
          ? 3
          : format === FPDFBitmap_BGRx || format === FPDFBitmap_BGRA
            ? 4
            : 0;
    if (channels === 0) return 'too-large';
    // The image maps the unit square to the page; row 0 is the top of the image.
    const covered = new Uint8Array(width * height);
    let any = false;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const [px, py] = apply(toPage, (x + 0.5) / width, 1 - (y + 0.5) / height);
        if (boxes.some((box) => inside(box, px, py))) {
          covered[y * width + x] = 1;
          any = true;
        }
      }
    }
    if (!any) return 'untouched';
    target = m.FPDFBitmap_Create(width, height, 0);
    if (!target) return 'too-large';
    const heap = (): Uint8Array => m.pdfium.HEAPU8;
    const from = m.FPDFBitmap_GetBuffer(source);
    const fromStride = m.FPDFBitmap_GetStride(source);
    const to = m.FPDFBitmap_GetBuffer(target);
    const toStride = m.FPDFBitmap_GetStride(target);
    for (let y = 0; y < height; y++) {
      const bytes = heap();
      for (let x = 0; x < width; x++) {
        const o = to + y * toStride + x * 4;
        if (covered[y * width + x]) {
          bytes[o] = fill[2];
          bytes[o + 1] = fill[1];
          bytes[o + 2] = fill[0];
        } else {
          const i = from + y * fromStride + x * channels;
          if (channels === 1) {
            const v = bytes[i] ?? 0;
            bytes[o] = v;
            bytes[o + 1] = v;
            bytes[o + 2] = v;
          } else {
            bytes[o] = bytes[i] ?? 0;
            bytes[o + 1] = bytes[i + 1] ?? 0;
            bytes[o + 2] = bytes[i + 2] ?? 0;
          }
        }
        bytes[o + 3] = 255;
      }
    }
    const pages = m.pdfium.wasmExports.malloc(4);
    try {
      m.pdfium.setValue(pages, page, 'i32');
      if (!m.FPDFImageObj_SetBitmap(pages, 1, image, target)) return 'too-large';
    } finally {
      m.pdfium.wasmExports.free(pages);
    }
    return 'painted';
  } finally {
    if (target) m.FPDFBitmap_Destroy(target);
    m.FPDFBitmap_Destroy(source);
  }
}

/** How far above the baseline the body of the letters goes, as a share of the font size. */
const BODY = 0.5;

/** A character as the redaction sees it. */
interface Glyph {
  /** The box PDFium gives it: flat, on the baseline, for an empty glyph. */
  readonly box: UserBox;
  /** Where it is read on the page: the body of the letter in the picture, for text over a scan. */
  readonly shown: UserBox;
}

/** Every character of a loaded page that is not blank, hidden ones included. */
function pageGlyphs(m: WrappedPdfiumModule, page: number): Glyph[] {
  const textPage = m.FPDFText_LoadPage(page);
  if (!textPage) throw new PdfBastionError('INTERNAL', 'PDFium could not read the text of a page.');
  const memory = m.pdfium.wasmExports.malloc(32);
  try {
    const glyphs: Glyph[] = [];
    const count = m.FPDFText_CountChars(textPage);
    for (let i = 0; i < count; i++) {
      const code = m.FPDFText_GetUnicode(textPage, i);
      // An unknown character (code 0) still holds something.
      if (code > 0 && code <= 0x10ffff && String.fromCodePoint(code).trim() === '') continue;
      const box = charBox(m, textPage, i, memory);
      if (!box) continue;
      const line = charLine(m, textPage, i, memory);
      const full = lineBox(box, line, isInvisible(m, textPage, i));
      glyphs.push({ box, shown: full === box ? box : lineBand(box, line, BODY, 0) });
    }
    return glyphs;
  } finally {
    m.pdfium.wasmExports.free(memory);
    m.FPDFText_ClosePage(textPage);
  }
}

/** A character touched by less than this, in points, is next to a box, not under it. */
const TOUCH = 0.05;

/** The part of a glyph that counts when a box only touches its edge. */
function core(box: UserBox): UserBox {
  const x = box.right - box.left > 4 * TOUCH ? TOUCH : 0;
  const y = box.top - box.bottom > 4 * TOUCH ? TOUCH : 0;
  return {
    left: box.left + x,
    bottom: box.bottom + y,
    right: box.right - x,
    top: box.top - y,
  };
}

/**
 * Removes the text under the boxes from the content streams.
 *
 * What PDFium returns does not say whether text is left: it is `false` when a box has no text under
 * it, and `true` on a page with an image even when hidden text stays. It also keeps an empty glyph
 * (the text OCR puts over a scan) that a box does not surround, such as a box drawn over a word a
 * little above its baseline. So the page is read again: what is left is removed glyph by glyph,
 * and nothing is saved if a single one resists.
 */
function removeText(
  m: WrappedPdfiumModule,
  page: number,
  index: number,
  boxes: readonly UserBox[],
  memory: Memory,
): void {
  const remove = (box: UserBox): void => {
    memory.setFloat(0, box.left);
    memory.setFloat(1, box.top);
    memory.setFloat(2, box.right);
    memory.setFloat(3, box.bottom);
    m.EPDFText_RedactInRect(page, memory.pointer, true, false);
  };
  const left = (): Glyph[] =>
    pageGlyphs(m, page).filter(({ shown }) => boxes.some((box) => overlaps(box, core(shown))));
  for (const box of boxes) remove(box);
  const resisting = left();
  if (resisting.length === 0) return;
  for (const { box } of resisting) {
    remove({
      left: box.left - TOUCH,
      bottom: box.bottom - TOUCH,
      right: box.right + TOUCH,
      top: box.top + TOUCH,
    });
  }
  if (left().length > 0) {
    throw new PdfBastionError('INTERNAL', `PDFium could not redact page ${index + 1}.`);
  }
}

/**
 * Removes paths and shadings that overlap the boxes and paints covered image pixels, in the page
 * and in its form XObjects. Returns how many images had to be removed.
 */
function redactObjects(
  m: WrappedPdfiumModule,
  page: number,
  boxes: readonly UserBox[],
  fill: readonly [number, number, number],
  memory: Memory,
): number {
  let removed = 0;
  const visit = (
    count: number,
    get: (i: number) => number,
    remove: (object: number) => boolean,
    toPage: Matrix,
    depth: number,
  ): void => {
    // Backwards: removing an object shifts the ones after it.
    for (let i = count - 1; i >= 0; i--) {
      const object = get(i);
      if (!object) continue;
      const type = m.FPDFPageObj_GetType(object);
      if (type === FPDF_PAGEOBJ_TEXT) continue;
      const local = objectBounds(m, object, memory);
      if (!local) continue;
      const bounds = boundsOf(toPage, local);
      if (!boxes.some((box) => overlaps(box, bounds))) continue;
      if (type === FPDF_PAGEOBJ_PATH || type === FPDF_PAGEOBJ_SHADING) {
        if (remove(object)) m.FPDFPageObj_Destroy(object);
      } else if (type === FPDF_PAGEOBJ_IMAGE) {
        const imageToPage = then(objectMatrix(m, object, memory), toPage);
        if (paintImage(m, page, object, imageToPage, boxes, fill) === 'too-large') {
          if (remove(object)) {
            m.FPDFPageObj_Destroy(object);
            removed++;
          }
        }
      } else if (type === FPDF_PAGEOBJ_FORM && depth < MAX_FORM_DEPTH) {
        const formToPage = then(objectMatrix(m, object, memory), toPage);
        visit(
          m.FPDFFormObj_CountObjects(object),
          (j) => m.FPDFFormObj_GetObject(object, j),
          (child) => m.FPDFFormObj_RemoveObject(object, child),
          formToPage,
          depth + 1,
        );
      }
    }
  };
  visit(
    m.FPDFPage_CountObjects(page),
    (i) => m.FPDFPage_GetObject(page, i),
    (object) => m.FPDFPage_RemoveObject(page, object),
    IDENTITY,
    0,
  );
  return removed;
}

function hasImages(m: WrappedPdfiumModule, page: number): boolean {
  const search = (count: number, get: (i: number) => number, depth: number): boolean => {
    for (let i = 0; i < count; i++) {
      const object = get(i);
      const type = m.FPDFPageObj_GetType(object);
      if (type === FPDF_PAGEOBJ_IMAGE) return true;
      if (
        type === FPDF_PAGEOBJ_FORM &&
        depth < MAX_FORM_DEPTH &&
        search(
          m.FPDFFormObj_CountObjects(object),
          (j) => m.FPDFFormObj_GetObject(object, j),
          depth + 1,
        )
      ) {
        return true;
      }
    }
    return false;
  };
  return search(m.FPDFPage_CountObjects(page), (i) => m.FPDFPage_GetObject(page, i), 0);
}

/** The text, centered in the box, as large as fits; upright in the displayed page. */
function drawOverlay(
  m: WrappedPdfiumModule,
  doc: number,
  page: number,
  box: UserBox,
  text: string,
  direction: Matrix,
  fill: readonly [number, number, number],
): void {
  const utf16 = m.pdfium.wasmExports.malloc((text.length + 1) * 2);
  try {
    for (let i = 0; i < text.length; i++)
      m.pdfium.setValue(utf16 + i * 2, text.charCodeAt(i), 'i16');
    m.pdfium.setValue(utf16 + text.length * 2, 0, 'i16');
    const make = (size: number): number => {
      const object = m.FPDFPageObj_NewTextObj(doc, 'Helvetica', size);
      if (object) m.FPDFText_SetText(object, utf16);
      return object;
    };
    // Measure at size 1: width per point of font size.
    const probe = make(1);
    if (!probe) return;
    const memory = new Memory(m, 16);
    let unitWidth: number;
    try {
      const bounds = objectBounds(m, probe, memory);
      unitWidth = bounds ? bounds.right - bounds.left : text.length * 0.6;
    } finally {
      memory.free();
      m.FPDFPageObj_Destroy(probe);
    }
    // Box size along the displayed page's axes.
    const across = Math.abs(direction[0]) > 0.5;
    const boxWidth = across ? box.right - box.left : box.top - box.bottom;
    const boxHeight = across ? box.top - box.bottom : box.right - box.left;
    const size = Math.min(boxHeight * 0.7, (boxWidth * 0.9) / Math.max(unitWidth, 0.01));
    if (size < 2) return;
    const object = make(size);
    if (!object) return;
    // Contrasting color: white on dark fills, black on light ones.
    const light = fill[0] * 0.299 + fill[1] * 0.587 + fill[2] * 0.114 > 140;
    const ink = light ? 0 : 255;
    m.FPDFPageObj_SetFillColor(object, ink, ink, ink, 255);
    const width = unitWidth * size;
    const centerX = (box.left + box.right) / 2;
    const centerY = (box.bottom + box.top) / 2;
    // Start of the baseline, so the text's center lands on the box's center.
    const [dx, dy] = [direction[0], direction[1]];
    const [ux, uy] = [direction[2], direction[3]];
    const ascent = size * 0.35;
    const x = centerX - (dx * width) / 2 - ux * ascent;
    const y = centerY - (dy * width) / 2 - uy * ascent;
    m.FPDFPageObj_Transform(object, dx, dy, ux, uy, x, y);
    m.FPDFPage_InsertObject(page, object);
  } finally {
    m.pdfium.wasmExports.free(utf16);
  }
}

function drawBox(
  m: WrappedPdfiumModule,
  page: number,
  box: UserBox,
  fill: readonly [number, number, number],
): void {
  const rect = m.FPDFPageObj_CreateNewRect(
    box.left,
    box.bottom,
    box.right - box.left,
    box.top - box.bottom,
  );
  if (!rect) throw new PdfBastionError('INTERNAL', 'PDFium could not create a redaction box.');
  m.FPDFPageObj_SetFillColor(rect, fill[0], fill[1], fill[2], 255);
  m.FPDFPath_SetDrawMode(rect, FPDF_FILLMODE_WINDING, false);
  m.FPDFPage_InsertObject(page, rect);
}

/**
 * Redacts the pages of `plan`, then every page when there is text to find.
 *
 * @internal
 */
export function redactPages(
  doc: PdfiumDocument,
  plan: RedactPlan,
  check: () => void,
): RedactReport {
  const m = loaded();
  const handle = live(doc);
  const pageCount = m.FPDF_GetPageCount(handle);
  const areas = new Map<number, Rect[]>();
  for (const page of plan.pages)
    areas.set(page.index, [...(areas.get(page.index) ?? []), ...page.areas]);
  const indexes =
    plan.matchers.length > 0
      ? Array.from({ length: pageCount }, (_, i) => i)
      : [...areas.keys()].sort((a, b) => a - b);
  let boxCount = 0;
  let imagesRemoved = 0;
  const pagesWithImages: number[] = [];
  for (const index of indexes) {
    check();
    const textBoxes = matchBoxes(doc, index, plan.matchers).map((box) => ({
      left: box.left - TEXT_MARGIN,
      bottom: box.bottom - TEXT_MARGIN,
      right: box.right + TEXT_MARGIN,
      top: box.top + TEXT_MARGIN,
    }));
    const page = m.FPDF_LoadPage(handle, index);
    if (!page) {
      throw new PdfBastionError('CORRUPT_FILE', `Page ${index + 1} cannot be read.`, {
        details: { page: index + 1 },
      });
    }
    const memory = new Memory(m, 32);
    try {
      // Public frame → user space: the inverse of PDFium's user space → public mapping.
      const toPublic = publicMapping(m, page, memory.pointer);
      const [ox, oy] = toPublic(0, 0);
      const [ax, ay] = toPublic(1, 0);
      const [cx, cy] = toPublic(0, 1);
      const forward: Matrix = [ax - ox, ay - oy, cx - ox, cy - oy, ox, oy];
      const det = forward[0] * forward[3] - forward[1] * forward[2];
      const inverse: Matrix = [
        forward[3] / det,
        -forward[1] / det,
        -forward[2] / det,
        forward[0] / det,
        (forward[2] * forward[5] - forward[3] * forward[4]) / det,
        (forward[1] * forward[4] - forward[0] * forward[5]) / det,
      ];
      const areaBoxes = (areas.get(index) ?? []).map((rect) =>
        boundsOf(inverse, {
          left: rect.x,
          bottom: rect.y,
          right: rect.x + rect.width,
          top: rect.y + rect.height,
        }),
      );
      const boxes = [...areaBoxes, ...textBoxes];
      if (plan.matchers.length > 0 && hasImages(m, page)) pagesWithImages.push(index + 1);
      if (boxes.length === 0) continue;
      removeText(m, page, index, boxes, memory);
      imagesRemoved += redactObjects(m, page, boxes, plan.fill, memory);
      // Displayed-page axes in user space: reading direction, then up.
      const right = [inverse[0], inverse[1]];
      const up = [-inverse[2], -inverse[3]];
      const norm = (v: number[]): [number, number] => {
        const length = Math.hypot(v[0] ?? 0, v[1] ?? 0) || 1;
        return [(v[0] ?? 0) / length, (v[1] ?? 0) / length];
      };
      const direction: Matrix = [...norm(right), ...norm(up), 0, 0];
      for (const box of boxes) {
        drawBox(m, page, box, plan.fill);
        if (plan.overlayText)
          drawOverlay(m, handle, page, box, plan.overlayText, direction, plan.fill);
      }
      if (!m.FPDFPage_GenerateContent(page)) {
        throw new PdfBastionError('INTERNAL', `PDFium could not rewrite page ${index + 1}.`);
      }
      boxCount += boxes.length;
    } finally {
      memory.free();
      m.FPDF_ClosePage(page);
    }
  }
  return { boxes: boxCount, pagesWithImages, imagesRemoved };
}
