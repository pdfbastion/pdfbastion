/**
 * Self-hosted WASM in a browser: the files the package ships in `dist/wasm/`, located through
 * `wasm.resolve` (asked from the workers) or `wasm.baseUrl` (inline). Its own file, so the page
 * starts with no engine loaded.
 */
import { samplePdf } from '@pdfbastion/test-utils';
import { beforeAll, describe, expect, it } from 'vitest';

import type * as Core from './index.ts';

let core: typeof Core;
const entry = new URL('../dist/index.js', import.meta.url);
// Built from the entry URL: Vite rewrites `new URL('<literal>', import.meta.url)` as an asset.
const wasmDir = new URL('wasm/', entry);

beforeAll(async () => {
  core = (await import(/* @vite-ignore */ entry.href)) as typeof Core;
});

describe('self-hosted WASM (browser)', () => {
  it('workers ask wasm.resolve on the page for each asset', async () => {
    const asked: string[] = [];
    core.configure({
      wasm: {
        resolve: (asset) => {
          asked.push(asset);
          return new URL(asset, wasmDir);
        },
      },
    });
    const input = await samplePdf({ pages: 1, size: [72, 72] });
    const [png] = await core.pdf(input).toImages({ dpi: 72 });
    const [webp] = await core.pdf(input).toImages({ dpi: 72, format: 'webp' });
    expect([png?.width, webp?.mimeType]).toEqual([72, 'image/webp']);
    expect(asked).toContain('pdfium.wasm');
    expect(asked).toContain('squoosh_png_bg.wasm');
    expect(asked.some((a) => a.startsWith('webp_enc'))).toBe(true);
  });

  it('inline runs load from wasm.baseUrl', async () => {
    core.configure({ workers: { enabled: false }, wasm: { baseUrl: wasmDir } });
    const input = await samplePdf({ pages: 1, size: [72, 72] });
    const [jpeg] = await core.pdf(input).toImages({ dpi: 72, format: 'jpeg' });
    expect(jpeg?.mimeType).toBe('image/jpeg');
    const loaded = performance
      .getEntriesByType('resource')
      .map((entry) => entry.name)
      .filter((name) => name.startsWith(wasmDir.href));
    expect(loaded).toEqual(
      expect.arrayContaining([`${wasmDir.href}pdfium.wasm`, `${wasmDir.href}mozjpeg_enc.wasm`]),
    );
  });
});
