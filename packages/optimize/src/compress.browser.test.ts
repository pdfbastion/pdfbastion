/**
 * `compress` in real browsers, against the built packages: the MozJPEG decoder and encoder load
 * from the WASM files a bundler serves.
 */
import { beforeAll, describe, expect, it } from 'vitest';

import type * as Core from '@pdfbastion/core';
import type * as InternalPdfLib from '@pdfbastion/core/internal/pdf-lib';
import type * as Optimize from './index.ts';

let core: typeof Core;
let kit: typeof InternalPdfLib;

beforeAll(async () => {
  const dist = (path: string): string => new URL(path, import.meta.url).href;
  core = (await import(/* @vite-ignore */ dist('../../core/dist/index.js'))) as typeof Core;
  kit = (await import(
    /* @vite-ignore */ dist('../../core/dist/internal-pdf-lib.js')
  )) as typeof InternalPdfLib;
  const optimize = (await import(/* @vite-ignore */ dist('../dist/index.js'))) as typeof Optimize;
  core.use(optimize.optimizePlugin);
});

describe('compress in the browser', () => {
  it('re-encodes and downsamples a JPEG', async () => {
    const width = 1600;
    const height = 1200;
    const data = new Uint8ClampedArray(width * height * 4);
    for (let i = 0; i < width * height; i++) {
      const x = i % width;
      data.set([(x * 255) / width, (i * 7) % 256, 128, 255], i * 4);
    }
    const jpeg = await kit.encodeJpeg({ data, width, height }, 95, false);
    const input = await core.fromImages([jpeg], { pageSize: 'A5' }).save();
    const out = await core.pdf(input).compress({ level: 'strong' }).save();
    expect(out.length).toBeLessThan(input.length / 2);
    await using doc = await core.openDocument(out);
    const image = await (await doc.getPage(1)).render({ dpi: 36 });
    expect(image.width).toBeGreaterThan(0);
  });
});
