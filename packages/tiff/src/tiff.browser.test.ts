/** TIFF files in real browsers, against the built packages. */
import { beforeAll, describe, expect, it } from 'vitest';

import type * as Core from '@pdfbastion/core';
import type * as Tiff from './index.ts';

/** A variable path: Vite rewrites literal ones. */
const url = (path: string): string => new URL(path, import.meta.url).href;

let core: typeof Core;
let scan: Blob;

beforeAll(async () => {
  core = (await import(/* @vite-ignore */ url('../../core/dist/index.js'))) as typeof Core;
  const tiff = (await import(/* @vite-ignore */ url('../dist/index.js'))) as typeof Tiff;
  core.use(tiff.tiffPlugin);
  scan = await (await fetch(new URL('./fixtures/fax.tif', import.meta.url))).blob();
});

describe('TIFF in the browser', () => {
  it.each([true, false])('makes a page of each page (workers: %s)', async (enabled) => {
    core.configure({ workers: { enabled } });
    const warnings: string[] = [];
    const bytes = await core
      .fromImages([scan])
      .save({ onWarning: ({ code }) => warnings.push(code) });
    expect(warnings).toEqual([]);
    const images = await core.pdf(bytes).toImages({ dpi: 96, format: 'png' });
    expect(images.map(({ width, height }) => [width, height])).toEqual([
      [200, 280],
      [200, 280],
      [200, 280],
    ]);
  });
});
