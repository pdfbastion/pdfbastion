import { withExifOrientation } from '@pdfbastion/test-utils';
import { describe, expect, it } from 'vitest';

import { isPdfBastionError } from '../../errors.ts';
import {
  detectImageFormat,
  jpegOrientation,
  orientationMatrix,
  pngSize,
  webpSize,
} from './images.ts';

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xdb, 0x00, 0x02, 0xff, 0xd9]);
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const ascii = (text: string): number[] => [...text].map((c) => c.charCodeAt(0));

function apply(m: readonly number[], u: number, v: number): [number, number] {
  const [a = 0, b = 0, c = 0, d = 0, e = 0, f = 0] = m;
  return [a * u + c * v + e, b * u + d * v + f];
}

function riff(chunk: string, body: readonly number[]): Uint8Array {
  const bytes = new Uint8Array(30);
  bytes.set(ascii(`RIFF\0\0\0\0WEBP${chunk}`));
  bytes.set(body, 16);
  return bytes;
}

describe('fromImages helpers', () => {
  it('detects formats from magic bytes', () => {
    expect(detectImageFormat(JPEG, { label: 'Image 1', details: { image: 1 } })).toBe('jpeg');
    expect(
      detectImageFormat(new Uint8Array([...PNG_SIGNATURE, 0, 0, 0, 0]), {
        label: 'Image 1',
        details: { image: 1 },
      }),
    ).toBe('png');
    expect(detectImageFormat(riff('VP8 ', []), { label: 'Image 1', details: { image: 1 } })).toBe(
      'webp',
    );
    try {
      detectImageFormat(new TextEncoder().encode('GIF89a......'), {
        label: 'Image 3',
        details: { image: 3 },
      });
      expect.unreachable();
    } catch (error) {
      expect(isPdfBastionError(error) && error.code).toBe('INVALID_INPUT');
      expect(isPdfBastionError(error) && error.details).toEqual({ image: 3 });
    }
  });

  it('reads the EXIF orientation of JPEG files', () => {
    expect(jpegOrientation(JPEG)).toBe(1);
    for (let o = 1; o <= 8; o += 1) expect(jpegOrientation(withExifOrientation(JPEG, o))).toBe(o);
    expect(jpegOrientation(withExifOrientation(JPEG, 9))).toBe(1);
  });

  it('places the first stored row where EXIF says, for all 8 orientations', () => {
    // Box (0, 0, 2, 1) in PDF space (y up). Stored image: (u, v) with v = 1 the first row.
    const box = [0, 0, 2, 1] as const;
    const corners = { TL: [0, 1], TR: [2, 1], BR: [2, 0], BL: [0, 0] } as const;
    // [where stored pixel (row 0, col 0) lands, where (row 0, last col) lands]
    const expected: Record<number, [keyof typeof corners, keyof typeof corners]> = {
      1: ['TL', 'TR'],
      2: ['TR', 'TL'],
      3: ['BR', 'BL'],
      4: ['BL', 'BR'],
      5: ['TL', 'BL'],
      6: ['TR', 'BR'],
      7: ['BR', 'TR'],
      8: ['BL', 'TL'],
    };
    for (const [o, [first, last]] of Object.entries(expected)) {
      const m = orientationMatrix(Number(o), ...box);
      expect([apply(m, 0, 1), apply(m, 1, 1)], `orientation ${o}`).toEqual([
        corners[first],
        corners[last],
      ]);
    }
  });

  it('reads PNG and WebP sizes from their headers', () => {
    const png = new Uint8Array(24);
    png.set([...PNG_SIGNATURE, 0, 0, 0, 13, ...ascii('IHDR')]);
    png.set([0, 0, 0x01, 0x00, 0, 0, 0x02, 0x00], 16);
    expect(pngSize(png)).toEqual({ width: 256, height: 512 });
    // Extended: 24-bit width - 1 and height - 1 at bytes 24 and 27.
    expect(webpSize(riff('VP8X', [0, 0, 0, 0, 0, 0, 0, 0, 0xff, 0x3f, 0, 0x01, 0, 0]))).toEqual({
      width: 16_384,
      height: 2,
    });
    // Lossless: 14-bit width - 1 and height - 1 packed after the 0x2f signature.
    expect(webpSize(riff('VP8L', [0, 0, 0, 0, 0x2f, 99, 0x40, 0x06, 0]))).toEqual({
      width: 100,
      height: 26,
    });
    // Lossy: 14-bit width and height at bytes 26 and 28.
    expect(webpSize(riff('VP8 ', [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0x40, 0x01, 0xf0, 0x00]))).toEqual({
      width: 320,
      height: 240,
    });
    expect(webpSize(riff('ABCD', []))).toBeUndefined();
  });
});
