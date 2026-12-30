/**
 * PNG files without a trip through full color. The pixels of most PNG files are stored the way a PDF
 * stores its own (deflate, with the same row filters), so they can be put in a page as they are:
 * faster, and many times smaller for the scans in black and white.
 */
import type { RgbaImage } from './codecs.ts';

const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;
const GRAY = 0;
const RGB = 2;
const PALETTE = 3;
/** Row filters go from 0 to 4. */
const LAST_FILTER = 4;

/** The pixels of a PNG file, still compressed. @internal */
export interface PngPixels {
  readonly width: number;
  readonly height: number;
  readonly bits: number;
  /** Channels stored for a pixel: 1 (gray, or a place in the palette) or 3. */
  readonly channels: 1 | 3;
  /** RGB colors, 3 bytes each. */
  readonly palette: Uint8Array | undefined;
  /** Zlib data: the rows, each after the number of its filter. */
  readonly data: Uint8Array;
}

function concat(parts: readonly Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((sum, { length }) => sum + length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

/** Reads what a PDF can store as it is; `undefined` for the other files, damaged ones included. */
function parse(bytes: Uint8Array): PngPixels | undefined {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 33 || SIGNATURE.some((byte, i) => bytes[i] !== byte)) return undefined;
  const [width, height] = [view.getUint32(16), view.getUint32(20)];
  const [bits = 0, color, compression, filter, interlace] = bytes.subarray(24, 29);
  if (width === 0 || height === 0 || compression !== 0 || filter !== 0 || interlace !== 0) {
    return undefined;
  }
  // 16 bits a channel would only make a larger file; transparency needs a second image.
  if (color !== GRAY && color !== RGB && color !== PALETTE) return undefined;
  if (!(color === RGB ? [8] : [1, 2, 4, 8]).includes(bits)) return undefined;
  const parts: Uint8Array[] = [];
  let palette: Uint8Array | undefined;
  for (let at = 8; ;) {
    if (at + 12 > bytes.length) return undefined;
    const size = view.getUint32(at);
    const end = at + 8 + size;
    if (end + 4 > bytes.length) return undefined;
    const type = String.fromCharCode(...bytes.subarray(at + 4, at + 8));
    if (type === 'IEND') break;
    if (type === 'tRNS') return undefined;
    if (type === 'PLTE') palette = bytes.subarray(at + 8, end);
    if (type === 'IDAT') parts.push(bytes.subarray(at + 8, end));
    at = end + 4;
  }
  if (color !== PALETTE) palette = undefined;
  else if (!palette || palette.length === 0 || palette.length % 3 !== 0 || palette.length > 768) {
    return undefined;
  }
  return { width, height, bits, channels: color === RGB ? 3 : 1, palette, data: concat(parts) };
}

/** Whether the data inflates to all the rows, and nothing else. Nothing is kept of them. */
async function isComplete({ width, height, bits, channels, data }: PngPixels): Promise<boolean> {
  const row = 1 + Math.ceil((width * channels * bits) / 8);
  const total = row * height;
  // Data that is hardly compressed is better compressed again.
  if (data.length >= total * 0.9) return false;
  const stream = new Blob([data as Uint8Array<ArrayBuffer>])
    .stream()
    .pipeThrough(new DecompressionStream('deflate'));
  const reader = stream.getReader();
  let size = 0;
  /** Where the next row starts. */
  let next = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return size === total;
      for (; next < size + value.length; next += row) {
        if ((value[next - size] ?? 0) > LAST_FILTER) return false;
      }
      size += value.length;
      if (size > total) return false;
    }
  } catch {
    return false;
  } finally {
    reader.cancel().catch(() => undefined);
  }
}

/**
 * The pixels of a PNG file that a PDF can store as they are, checked to the end. `undefined` when it
 * has to be decoded: transparency, 16 bits, interlaced, damaged.
 *
 * @internal
 */
export async function readPngPixels(bytes: Uint8Array): Promise<PngPixels | undefined> {
  if (typeof DecompressionStream !== 'function') return undefined;
  const pixels = parse(bytes);
  return pixels && (await isComplete(pixels)) ? pixels : undefined;
}

let crcTable: Uint32Array | undefined;

function crc32(bytes: Uint8Array): number {
  crcTable ??= Uint32Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c;
  });
  let crc = 0xffffffff;
  for (const byte of bytes) crc = (crcTable[(crc ^ byte) & 0xff] ?? 0) ^ (crc >>> 8);
  return ~crc >>> 0;
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  out.set(new TextEncoder().encode(type), 4);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

/**
 * A PNG file with one bit a pixel, when the image is only opaque black and white; `undefined`
 * otherwise.
 *
 * @internal
 */
export async function encodeBlackAndWhite({
  data,
  width,
  height,
}: RgbaImage): Promise<Uint8Array<ArrayBuffer> | undefined> {
  if (typeof CompressionStream !== 'function') return undefined;
  const row = 1 + Math.ceil(width / 8);
  const rows = new Uint8Array(row * height);
  let at = 0;
  for (let y = 0; y < height; y += 1) {
    const start = y * row + 1;
    for (let x = 0; x < width; x += 1, at += 4) {
      const value = data[at];
      if (value !== 0 && value !== 255) return undefined;
      if (data[at + 1] !== value || data[at + 2] !== value || data[at + 3] !== 255) {
        return undefined;
      }
      if (value === 255) rows[start + (x >> 3)] = (rows[start + (x >> 3)] ?? 0) | (0x80 >> (x & 7));
    }
  }
  const compressed = new Blob([rows]).stream().pipeThrough(new CompressionStream('deflate'));
  const header = new Uint8Array(13);
  new DataView(header.buffer).setUint32(0, width);
  new DataView(header.buffer).setUint32(4, height);
  header[8] = 1;
  return concat([
    new Uint8Array(SIGNATURE),
    chunk('IHDR', header),
    chunk('IDAT', new Uint8Array(await new Response(compressed).arrayBuffer())),
    chunk('IEND', new Uint8Array()),
  ]);
}
