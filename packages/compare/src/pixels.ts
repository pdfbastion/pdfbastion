/**
 * Pixel differences between two drawings of a page: how much changed, where, and a picture of it.
 */
import type { PageBitmap } from '@pdfbastion/core/internal';

/** A box in pixels. */
export interface PixelBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface PixelDiff {
  /** Size covering both pages. */
  readonly width: number;
  readonly height: number;
  /** Per pixel: what changed there. */
  readonly marks: Uint8Array;
  readonly changed: number;
}

/** Values of `PixelDiff.marks`. */
const SAME = 0;
/** Darker in `a`: something is gone. */
const REMOVED = 1;
/** Darker in `b`: something is new. */
const ADDED = 2;

/** Largest value of the distance below: black against white. */
const MAX_DISTANCE = 35_215;

/**
 * Compare two pages drawn at the same resolution, aligned at their top-left corner. `threshold`
 * is the distance (0–1) under which colors count as equal, measured in YIQ, where equal distances
 * look about equally different (Kotsarenko and Ramos, 2010). Where only one page reaches, the
 * pixels count as changed.
 */
export function diffPixels(a: PageBitmap, b: PageBitmap, threshold: number): PixelDiff {
  const width = Math.max(a.width, b.width);
  const height = Math.max(a.height, b.height);
  const marks = new Uint8Array(width * height);
  const limit = MAX_DISTANCE * threshold * threshold;
  let changed = 0;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const inA = x < a.width && y < a.height;
      const inB = x < b.width && y < b.height;
      let mark: number;
      if (inA && inB) {
        const i = (y * a.width + x) * 4;
        const j = (y * b.width + x) * 4;
        const red = (a.bytes[i] ?? 0) - (b.bytes[j] ?? 0);
        const green = (a.bytes[i + 1] ?? 0) - (b.bytes[j + 1] ?? 0);
        const blue = (a.bytes[i + 2] ?? 0) - (b.bytes[j + 2] ?? 0);
        if (red === 0 && green === 0 && blue === 0) continue;
        const luma = 0.29889531 * red + 0.58662247 * green + 0.11448223 * blue;
        const i2 = 0.59597799 * red - 0.2741761 * green - 0.32180189 * blue;
        const q = 0.21147017 * red - 0.52261711 * green + 0.31114694 * blue;
        if (0.5053 * luma * luma + 0.299 * i2 * i2 + 0.1957 * q * q <= limit) continue;
        mark = luma < 0 ? REMOVED : ADDED;
      } else {
        mark = inA ? REMOVED : ADDED;
      }
      marks[y * width + x] = mark;
      changed += 1;
    }
  }
  return { width, height, marks, changed };
}

/**
 * Boxes around the changes. Changes closer than about `reach` pixels are in one box, so a word
 * or a paragraph is one change, not one per letter.
 */
export function changedRegions({ width, height, marks }: PixelDiff, reach: number): PixelBox[] {
  const tile = Math.max(1, Math.round(reach));
  const columns = Math.ceil(width / tile);
  const rows = Math.ceil(height / tile);
  // Exact bounds of the changes of each tile: left, top, right, bottom.
  const bounds = new Map<number, [number, number, number, number]>();
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (marks[y * width + x] === SAME) continue;
      const key = Math.floor(y / tile) * columns + Math.floor(x / tile);
      const box = bounds.get(key);
      if (!box) bounds.set(key, [x, y, x + 1, y + 1]);
      else {
        box[0] = Math.min(box[0], x);
        box[2] = Math.max(box[2], x + 1);
        box[3] = y + 1;
      }
    }
  }
  const boxes: [number, number, number, number][] = [];
  const seen = new Set<number>();
  for (const first of bounds.keys()) {
    if (seen.has(first)) continue;
    seen.add(first);
    const queue = [first];
    const box: [number, number, number, number] = [width, height, 0, 0];
    for (let key = queue.pop(); key !== undefined; key = queue.pop()) {
      grow(box, bounds.get(key) ?? box);
      const column = key % columns;
      const row = (key - column) / columns;
      for (let r = Math.max(0, row - 1); r <= Math.min(rows - 1, row + 1); r += 1) {
        for (let c = Math.max(0, column - 1); c <= Math.min(columns - 1, column + 1); c += 1) {
          const next = r * columns + c;
          if (seen.has(next) || !bounds.has(next)) continue;
          seen.add(next);
          queue.push(next);
        }
      }
    }
    boxes.push(box);
  }
  return mergeOverlaps(boxes)
    .sort((p, q) => p[1] - q[1] || p[0] - q[0])
    .map(([left, top, right, bottom]) => ({
      x: left,
      y: top,
      width: right - left,
      height: bottom - top,
    }));
}

type Bounds = [left: number, top: number, right: number, bottom: number];

function grow(box: Bounds, other: Readonly<Bounds>): void {
  box[0] = Math.min(box[0], other[0]);
  box[1] = Math.min(box[1], other[1]);
  box[2] = Math.max(box[2], other[2]);
  box[3] = Math.max(box[3], other[3]);
}

/** A long change can surround another: give one box then. */
function mergeOverlaps(boxes: readonly Bounds[]): Bounds[] {
  let current = boxes.map((box): Bounds => [...box]);
  for (;;) {
    const out: Bounds[] = [];
    for (const box of current) {
      const other = out.find(
        (o) => box[0] < o[2] && o[0] < box[2] && box[1] < o[3] && o[1] < box[3],
      );
      if (other) grow(other, box);
      else out.push(box);
    }
    if (out.length === current.length) return out;
    current = out;
  }
}

/** What was removed: red. What was added: blue, told apart from red with any color vision. */
const COLORS = { [REMOVED]: [214, 40, 40], [ADDED]: [0, 92, 230] } as const;
const REGION_FILL = [255, 243, 196] as const;
const REGION_EDGE = [235, 170, 0] as const;

/**
 * Page `b` in pale gray, with a frame around each region, what `a` had there in red and what `b`
 * has in blue.
 */
export function highlight(
  a: PageBitmap,
  b: PageBitmap,
  { width, height, marks }: PixelDiff,
  regions: readonly PixelBox[],
  margin: number,
): PageBitmap {
  const bytes = new Uint8Array(width * height * 4).fill(255);
  const put = (at: number, red: number, green: number, blue: number): void => {
    bytes[at] = red;
    bytes[at + 1] = green;
    bytes[at + 2] = blue;
  };
  const gray = (image: PageBitmap, x: number, y: number): number => {
    if (x >= image.width || y >= image.height) return 255;
    const i = (y * image.width + x) * 4;
    const { [i]: red = 255, [i + 1]: green = 255, [i + 2]: blue = 255 } = image.bytes;
    return 0.299 * red + 0.587 * green + 0.114 * blue;
  };
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const pale = 255 - (255 - gray(b, x, y)) * 0.45;
      put((y * width + x) * 4, pale, pale, pale);
    }
  }
  const pad = Math.max(1, Math.round(margin));
  for (const region of regions) {
    const left = Math.max(0, region.x - pad);
    const top = Math.max(0, region.y - pad);
    const right = Math.min(width, region.x + region.width + pad);
    const bottom = Math.min(height, region.y + region.height + pad);
    for (let y = top; y < bottom; y += 1) {
      for (let x = left; x < right; x += 1) {
        const edge = y === top || y === bottom - 1 || x === left || x === right - 1;
        const color = edge ? REGION_EDGE : REGION_FILL;
        const at = (y * width + x) * 4;
        const shade = edge ? 1 : (bytes[at] ?? 255) / 255;
        put(at, color[0] * shade, color[1] * shade, color[2] * shade);
      }
    }
  }
  for (let i = 0; i < marks.length; i += 1) {
    const mark = marks[i];
    if (mark !== REMOVED && mark !== ADDED) continue;
    const [x, y] = [i % width, Math.floor(i / width)];
    // Keep the soft edges of letters: a pale pixel gets a pale color.
    const ink = Math.max(0.35, 1 - gray(mark === REMOVED ? a : b, x, y) / 255);
    const [red, green, blue] = COLORS[mark];
    put(i * 4, 255 - (255 - red) * ink, 255 - (255 - green) * ink, 255 - (255 - blue) * ink);
  }
  return { bytes, width, height };
}
