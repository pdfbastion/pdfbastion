/**
 * `ocr` in real browsers, against the built packages: the engine's WASM file and the worker load
 * from where a bundler serves them.
 */
import { beforeAll, describe, expect, it } from 'vitest';

import type * as Core from '@pdfbastion/core';
import type * as Ocr from './index.ts';

const LINES = ['Contrat de location', 'Le dépôt de garantie est versé'];

/** A variable path: Vite rewrites literal ones. */
const url = (path: string): string => new URL(path, import.meta.url).href;

let core: typeof Core;
let language: Uint8Array;

beforeAll(async () => {
  core = (await import(/* @vite-ignore */ url('../../core/dist/index.js'))) as typeof Core;
  const ocr = (await import(/* @vite-ignore */ url('../dist/index.js'))) as typeof Ocr;
  core.use(ocr.ocrPlugin);
  const response = await fetch(
    new URL('../../test-utils/languages/fra.traineddata', import.meta.url),
  );
  language = new Uint8Array(await response.arrayBuffer());
  if (language.length < 1_000_000) {
    throw new Error('Language files are missing: run `pnpm ocr:languages` first.');
  }
});

/** Pages that only hold a picture of text, drawn by the browser. */
async function scan(pages: number): Promise<Uint8Array> {
  const canvas = document.createElement('canvas');
  canvas.width = 1100;
  canvas.height = 400;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('No canvas');
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = '#000';
  context.font = '48px sans-serif';
  LINES.forEach((line, i) => {
    context.fillText(line, 60, 120 + i * 120);
  });
  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob(resolve, 'image/png');
  });
  if (!blob) throw new Error('No picture');
  return core.fromImages(Array.from({ length: pages }, () => blob)).save();
}

describe('ocr in the browser', () => {
  it.each([true, false])('makes a scan searchable (workers: %s)', async (enabled) => {
    core.configure({ workers: { enabled } });
    const warnings: string[] = [];
    const text = await core
      .pdf(await scan(2))
      .ocr({ language })
      .toText({ onWarning: ({ code }) => warnings.push(code) });
    expect(warnings).toEqual([]);
    const pages = text.split('\f').filter((page) => page.trim() !== '');
    expect(pages.map((page) => page.trim().split(/\s*\n\s*/))).toEqual([LINES, LINES]);
  });

  it('asks the page where the engine is, from its workers', async () => {
    const asked: string[] = [];
    core.configure({
      workers: { enabled: true },
      wasm: {
        resolve: (asset) => {
          asked.push(asset);
          return asset === 'tesseract-core.wasm'
            ? new URL('../dist/wasm/tesseract-core.wasm', import.meta.url)
            : new URL('../../core/dist/wasm/pdfium.wasm', import.meta.url);
        },
      },
    });
    const text = await core
      .pdf(await scan(1))
      .ocr({ language })
      .toText();
    expect(text).toContain(LINES[0]);
    expect([...new Set(asked)].sort()).toEqual(['pdfium.wasm', 'tesseract-core.wasm']);
  });
});
