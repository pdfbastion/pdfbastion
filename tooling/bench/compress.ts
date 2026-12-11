/**
 * Compression benchmark: `compress()` at each level on generated documents (no third-party
 * files, so anyone can reproduce the numbers). Prints a Markdown table for
 * `docs/compression.md`.
 *
 * Usage: `pnpm bench:compress`, after `pnpm build`.
 */
import { readFile } from 'node:fs/promises';

import { configure, fromImages, pdf, use } from '../../packages/core/dist/index.js';
import { encodeImage, encodeJpeg } from '../../packages/core/dist/internal-pdf-lib.js';
import { optimizePlugin } from '../../packages/optimize/dist/index.js';

interface Image {
  readonly data: Uint8ClampedArray;
  readonly width: number;
  readonly height: number;
}

const LEVELS = ['light', 'balanced', 'strong'] as const;

/** Deterministic noise in [0, 1). */
function random(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
    return state / 2_147_483_648;
  };
}

/** A photo: smooth color fields, edges and fine grain. */
function photo(width: number, height: number, seed: number): Image {
  const noise = random(seed);
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const sky = y < height * (0.45 + 0.05 * Math.sin(x / 90 + seed));
      const grain = (noise() - 0.5) * 18;
      data[i] = (sky ? 110 + (y * 80) / height : 70 + 50 * Math.sin(x / 37)) + grain;
      data[i + 1] = (sky ? 160 + (y * 60) / height : 110 + 40 * Math.cos(y / 23)) + grain;
      data[i + 2] = (sky ? 230 : 60 + 30 * Math.sin((x + y) / 51)) + grain;
      data[i + 3] = 255;
    }
  }
  return { data, width, height };
}

/** A scanned page at 300 dpi: off-white paper with grain, and dark lines of "text". */
function scan(seed: number): Image {
  const width = 2480;
  const height = 3508;
  const noise = random(seed);
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    const line = y > 300 && y < 3200 && y % 70 < 28;
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const ink = line && x > 250 && x < 2230 && (x * 7 + Math.floor(y / 70) * 13) % 61 < 40;
      const value = (ink ? 40 : 238) + (noise() - 0.5) * 20;
      data[i] = value;
      data[i + 1] = value;
      data[i + 2] = value;
      data[i + 3] = 255;
    }
  }
  return { data, width, height };
}

/** A screenshot: flat panels, a few colors, sharp edges. */
function screenshot(seed: number): Image {
  const width = 1600;
  const height = 1000;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const sidebar = x < 280;
      const header = y < 64;
      const row = !sidebar && !header && y % 48 < 2;
      const text = !header && (x + seed * 17) % 120 < 70 && y % 48 > 16 && y % 48 < 30;
      const [r, g, b] = header
        ? [32, 48, 88]
        : sidebar
          ? [240, 242, 246]
          : row
            ? [220, 224, 230]
            : text
              ? [60, 64, 72]
              : [255, 255, 255];
      data.set([r, g, b, 255], i);
    }
  }
  return { data, width, height };
}

async function documents(): Promise<[string, Uint8Array][]> {
  const photos = await Promise.all(
    [1, 2, 3, 4].map((seed) => encodeJpeg(photo(3000, 2000, seed), 95, false)),
  );
  const scans = await Promise.all([1, 2, 3].map((seed) => encodeJpeg(scan(seed), 90, true)));
  const shots = await Promise.all(
    [1, 2, 3, 4].map((seed) => encodeImage(screenshot(seed), 'png', 100)),
  );
  return [
    ['Photos: 4 pages, 3000×2000 JPEG q95', await fromImages(photos, { pageSize: 'A4' }).save()],
    [
      'Scans: 3 pages, gray JPEG q90 at 300 dpi',
      await fromImages(scans, { pageSize: 'A4' }).save(),
    ],
    ['Screenshots: 4 pages, 1600×1000 PNG', await fromImages(shots, { pageSize: 'A4' }).save()],
    [
      'Text only: 120 pages (corpus `many-pages.pdf`)',
      new Uint8Array(await readFile(new URL('../../test-corpus/many-pages.pdf', import.meta.url))),
    ],
  ];
}

const kb = (bytes: number): string => `${(bytes / 1024).toFixed(0)} KB`;

configure({ workers: { enabled: false } });
use(optimizePlugin);

const rows: string[] = [];
for (const [label, input] of await documents()) {
  const cells = [label, kb(input.length)];
  for (const level of LEVELS) {
    const start = performance.now();
    const out = await pdf(input).compress({ level }).save();
    const ms = performance.now() - start;
    cells.push(
      `${kb(out.length)} (${((100 * out.length) / input.length).toFixed(0)} %, ${(ms / 1000).toFixed(1)} s)`,
    );
  }
  rows.push(`| ${cells.join(' | ')} |`);
}
console.log('| Document | Input | light | balanced | strong |');
console.log('| --- | --- | --- | --- | --- |');
for (const row of rows) console.log(row);
