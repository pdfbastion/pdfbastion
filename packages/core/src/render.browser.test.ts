/**
 * Golden renders in real browsers (Chromium, Firefox, WebKit) against the built package, with the
 * WASM files loaded as an application bundler serves them. The same reference images as the Node
 * test: one engine build, the same pixels everywhere.
 */
import { beforeAll, describe, expect, it } from 'vitest';

import type * as Core from './index.ts';
import { decodePng, diffRatio, GOLDEN_CASES, goldenUrl, MAX_DIFF_RATIO } from './golden/golden.ts';

let core: typeof Core;

beforeAll(async () => {
  const entry = new URL('../dist/index.js', import.meta.url).href;
  core = (await import(/* @vite-ignore */ entry)) as typeof Core;
});

describe('golden renders (browser)', () => {
  for (const golden of GOLDEN_CASES) {
    it(golden.name, async () => {
      const actual = await decodePng(await golden.render(core));
      expect([actual.width, actual.height]).toEqual([golden.width, golden.height]);
      const reference = await fetch(goldenUrl(golden.name));
      const expected = await decodePng(new Uint8Array(await reference.arrayBuffer()));
      expect(diffRatio(actual, expected)).toBeLessThanOrEqual(MAX_DIFF_RATIO);
    });
  }

  it('encodes JPEG and WebP', async () => {
    const { renderTestPdf } = await import('@pdfbastion/test-utils');
    const input = await renderTestPdf();
    const [jpeg] = await core.pdf(input).toImages({ pages: [1], format: 'jpeg', dpi: 72 });
    const [webp] = await core.pdf(input).toImages({ pages: [1], format: 'webp', dpi: 72 });
    expect([...(jpeg?.bytes.subarray(0, 3) ?? [])]).toEqual([0xff, 0xd8, 0xff]);
    expect(new TextDecoder().decode(webp?.bytes.subarray(8, 12))).toBe('WEBP');
  });
});
