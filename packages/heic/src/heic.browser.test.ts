/** HEIC photos in real browsers, against the built packages. */
import { beforeAll, describe, expect, it } from 'vitest';

import type * as Core from '@pdfbastion/core';
import type * as Heic from './index.ts';

/** A variable path: Vite rewrites literal ones. */
const url = (path: string): string => new URL(path, import.meta.url).href;

let core: typeof Core;
let photo: Blob;

beforeAll(async () => {
  core = (await import(/* @vite-ignore */ url('../../core/dist/index.js'))) as typeof Core;
  const heic = (await import(/* @vite-ignore */ url('../dist/index.js'))) as typeof Heic;
  core.use(heic.heicPlugin);
  photo = await (await fetch(new URL('./fixtures/display-p3.heic', import.meta.url))).blob();
});

describe('HEIC in the browser', () => {
  it.each([true, false])('makes a PDF from photos (workers: %s)', async (enabled) => {
    core.configure({ workers: { enabled } });
    const warnings: string[] = [];
    const bytes = await core
      .fromImages([photo, photo])
      .save({ onWarning: ({ code }) => warnings.push(code) });
    expect(warnings).toEqual([]);
    const images = await core.pdf(bytes).toImages({ dpi: 96, format: 'png' });
    expect(images.map(({ width, height }) => [width, height])).toEqual([
      [240, 160],
      [240, 160],
    ]);
  });
});
