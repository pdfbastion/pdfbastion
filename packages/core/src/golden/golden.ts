/**
 * Golden render cases, shared by the Node test (`render.test.ts`, from source) and the browser
 * test (`render.browser.test.ts`, against `dist/`): the same pages must render to the same pixels
 * everywhere. Reference images live next to this file; refresh them with
 * `UPDATE_GOLDEN=1 pnpm vitest run --project unit packages/core/src/render.test.ts`.
 */
import { renderTestPdf, withExifOrientation } from '@pdfbastion/test-utils';

import type * as Core from '../index.ts';
import { compileWasm, wasmBytes } from '../engines/wasm.ts';

export interface GoldenCase {
  readonly name: string;
  readonly width: number;
  readonly height: number;
  readonly render: (core: typeof Core) => Promise<Uint8Array>;
}

async function page(
  core: typeof Core,
  n: number,
  background?: Core.Color | 'transparent',
): Promise<Uint8Array> {
  const [image] = await core
    .pdf(await renderTestPdf())
    .toImages({ pages: [n], dpi: 144, ...(background === undefined ? {} : { background }) });
  if (!image) throw new Error(`No image for page ${n}`);
  return image.bytes;
}

export const GOLDEN_CASES: readonly GoldenCase[] = [
  { name: 'page-1', width: 400, height: 300, render: (core) => page(core, 1) },
  { name: 'page-2-rotated', width: 300, height: 400, render: (core) => page(core, 2) },
  { name: 'page-3-cropped-form', width: 440, height: 340, render: (core) => page(core, 3) },
  {
    name: 'page-1-transparent',
    width: 400,
    height: 300,
    render: (core) => page(core, 1, 'transparent'),
  },
  {
    name: 'page-1-tinted',
    width: 400,
    height: 300,
    render: (core) => page(core, 1, '#ffeeaa'),
  },
  {
    // A camera JPEG stored sideways (EXIF orientation 6) becomes an upright portrait page.
    name: 'from-images-exif-6',
    width: 150,
    height: 200,
    render: async (core) => {
      const [jpeg] = await core
        .pdf(await renderTestPdf())
        .toImages({ pages: [1], dpi: 72, format: 'jpeg', quality: 90 });
      if (!jpeg) throw new Error('No JPEG');
      const [image] = await core
        .fromImages([withExifOrientation(jpeg.bytes, 6)])
        .toImages({ dpi: 96 });
      if (!image) throw new Error('No image');
      return image.bytes;
    },
  },
];

export interface Pixels {
  readonly data: Uint8ClampedArray;
  readonly width: number;
  readonly height: number;
}

let pngDecoder: Promise<(bytes: Uint8Array) => Promise<Pixels>> | undefined;

/** Decode a PNG with the same codec the library uses. */
export function decodePng(bytes: Uint8Array): Promise<Pixels> {
  pngDecoder ??= (async () => {
    const codec = await import('@jsquash/png/decode.js');
    const wasm = await wasmBytes(
      'squoosh_png_bg.wasm',
      '@jsquash/png/codec/pkg/squoosh_png_bg.wasm',
    );
    await codec.init(wasm === undefined ? undefined : await compileWasm(wasm));
    return async (png: Uint8Array) => {
      const image = await codec.decode(png.slice().buffer);
      return { data: image.data, width: image.width, height: image.height };
    };
  })();
  return pngDecoder.then((decode) => decode(bytes));
}

/** Pixels whose channels differ by more than `threshold`, as a fraction of all pixels. */
export function diffRatio(actual: Pixels, expected: Pixels, threshold = 8): number {
  if (actual.width !== expected.width || actual.height !== expected.height) return 1;
  let different = 0;
  for (let i = 0; i < actual.data.length; i += 4) {
    for (let c = 0; c < 4; c += 1) {
      if (Math.abs((actual.data[i + c] ?? 0) - (expected.data[i + c] ?? 0)) > threshold) {
        different += 1;
        break;
      }
    }
  }
  return different / (actual.width * actual.height);
}

/** Largest share of pixels allowed to differ from the reference image. */
export const MAX_DIFF_RATIO = 0.002;

/** URL of a reference image. */
export function goldenUrl(name: string): URL {
  return new URL(`./${name}.png`, import.meta.url);
}
