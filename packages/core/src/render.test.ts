/**
 * Rendering and `fromImages` in Node, through the worker pool, against the golden images shared
 * with the browser test.
 */
import { loadPdf, renderTestPdf, samplePdf, withExifOrientation } from '@pdfbastion/test-utils';
import { afterAll, describe, expect, it } from 'vitest';

import * as core from './index.ts';
import { configure, fromImages, isPdfBastionError, pdf, runRecipe } from './index.ts';
import { resetConfig } from './config.ts';
import { decodePng, diffRatio, GOLDEN_CASES, goldenUrl, MAX_DIFF_RATIO } from './golden/golden.ts';
import { shutdownWorkerPool } from './runtime/run.ts';

// This package has no Node typings: the few Node APIs used here are typed by hand.
const fsModule = 'node:fs/promises';
const fs = (await import(fsModule)) as {
  readFile: (url: URL) => Promise<Uint8Array>;
  writeFile: (url: URL, data: Uint8Array) => Promise<void>;
};
const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env;

afterAll(async () => {
  resetConfig();
  await shutdownWorkerPool();
});

async function rejection(promise: Promise<unknown>): Promise<core.PdfBastionError> {
  try {
    await promise;
  } catch (error) {
    if (isPdfBastionError(error)) return error;
    throw error;
  }
  throw new Error('Expected a rejection');
}

describe('golden renders (Node)', () => {
  for (const golden of GOLDEN_CASES) {
    it(golden.name, async () => {
      const png = await golden.render(core);
      const actual = await decodePng(png);
      expect([actual.width, actual.height]).toEqual([golden.width, golden.height]);
      if (env?.['UPDATE_GOLDEN'] === '1') {
        await fs.writeFile(goldenUrl(golden.name), png);
        return;
      }
      const expected = await decodePng(new Uint8Array(await fs.readFile(goldenUrl(golden.name))));
      expect(diffRatio(actual, expected)).toBeLessThanOrEqual(MAX_DIFF_RATIO);
    });
  }
});

describe('toImages', () => {
  it('renders every page by default, with sizes from the dpi', async () => {
    const images = await pdf(await samplePdf({ pages: 2, size: [144, 72] })).toImages({ dpi: 72 });
    expect(images.map((i) => [i.page, i.width, i.height, i.mimeType])).toEqual([
      [1, 144, 72, 'image/png'],
      [2, 144, 72, 'image/png'],
    ]);
  });

  it('encodes JPEG and WebP', async () => {
    const input = await renderTestPdf();
    const [jpeg] = await pdf(input).toImages({ pages: [1], format: 'jpeg', dpi: 72 });
    const [webp] = await pdf(input).toImages({ pages: [1], format: 'webp', dpi: 72, quality: 50 });
    expect(jpeg?.mimeType).toBe('image/jpeg');
    expect([...(jpeg?.bytes.subarray(0, 3) ?? [])]).toEqual([0xff, 0xd8, 0xff]);
    expect(webp?.mimeType).toBe('image/webp');
    expect(new TextDecoder().decode(webp?.bytes.subarray(8, 12))).toBe('WEBP');
  });

  it('renders the result of the previous steps', async () => {
    const images = await pdf(await samplePdf({ pages: 3, size: [100, 50] }))
      .extractPages([2])
      .rotate({ degrees: 90 })
      .toImages({ dpi: 72 });
    expect(images.map((i) => [i.page, i.width, i.height])).toEqual([[1, 50, 100]]);
  });

  it('opens encrypted files with their password', async () => {
    const { encryptedPdf } = await import('@pdfbastion/test-utils');
    const input = await encryptedPdf({ userPassword: 'u', ownerPassword: 'o' }, { pages: 1 });
    expect((await rejection(pdf(input).toImages())).code).toBe('PASSWORD_REQUIRED');
    expect((await rejection(pdf(input, { password: 'x' }).toImages())).code).toBe('WRONG_PASSWORD');
    const images = await pdf(input, { password: 'u' }).toImages({ dpi: 10 });
    expect(images).toHaveLength(1);
  });

  it('validates options before reading any input', async () => {
    const input = await samplePdf({ pages: 1 });
    const jpegTransparent = pdf(input).toImages({ format: 'jpeg', background: 'transparent' });
    expect((await rejection(jpegTransparent)).code).toBe('INVALID_ARGUMENT');
    expect((await rejection(pdf(input).toImages({ dpi: 0 }))).code).toBe('INVALID_ARGUMENT');
    expect((await rejection(pdf(input).toImages({ pages: [5] }))).code).toBe('PAGE_OUT_OF_RANGE');
  });

  it('refuses renders above the pixel limit', async () => {
    const huge = await samplePdf({ pages: 1, size: [14_400, 14_400] });
    const error = await rejection(pdf(huge).toImages({ dpi: 72 }));
    expect(error.code).toBe('LIMIT_EXCEEDED');
    expect(error.details).toMatchObject({ limit: 'pixels', page: 1 });
  });

  it('runs inline too', async () => {
    configure({ workers: { enabled: false } });
    try {
      const [image] = await pdf(await samplePdf({ pages: 1, size: [72, 72] })).toImages({
        dpi: 72,
      });
      expect([image?.width, image?.height]).toEqual([72, 72]);
    } finally {
      resetConfig();
    }
  });
});

describe('fromImages', () => {
  async function png(width: number, height: number): Promise<Uint8Array> {
    const [image] = await pdf(await samplePdf({ pages: 1, size: [width, height] })).toImages({
      dpi: 72,
    });
    if (!image) throw new Error('No image');
    return image.bytes;
  }

  it('makes each page the image size by default (96 dpi)', async () => {
    const bytes = await fromImages([await png(200, 100), await png(40, 80)]).save();
    const doc = await loadPdf(bytes);
    expect(doc.getPages().map((p) => [p.getWidth(), p.getHeight()])).toEqual([
      [150, 75],
      [30, 60],
    ]);
  });

  it('places images on a page size with margins, turning pages to the image', async () => {
    const bytes = await fromImages([await png(200, 100), await png(40, 80)], {
      pageSize: 'A4',
      margin: 20,
    }).save();
    const doc = await loadPdf(bytes);
    expect(doc.getPages().map((p) => [p.getWidth(), p.getHeight()])).toEqual([
      [841.89, 595.28],
      [595.28, 841.89],
    ]);
    const portrait = await fromImages([await png(200, 100)], {
      pageSize: 'A4',
      orientation: 'portrait',
    }).save();
    expect((await loadPdf(portrait)).getPage(0).getWidth()).toBe(595.28);
  });

  it('accepts JPEG and WebP, and reads EXIF orientation', async () => {
    const input = await samplePdf({ pages: 1, size: [200, 100] });
    const [jpeg] = await pdf(input).toImages({ format: 'jpeg', dpi: 72 });
    const [webp] = await pdf(input).toImages({ format: 'webp', dpi: 72 });
    if (!jpeg || !webp) throw new Error('No images');
    const info = await fromImages([
      jpeg.bytes,
      withExifOrientation(jpeg.bytes, 6),
      webp.bytes,
    ]).info();
    expect(info.pages.map((p) => [p.width, p.height])).toEqual([
      [150, 75],
      [75, 150],
      [150, 75],
    ]);
  });

  it('keeps the JPEG bytes as they are', async () => {
    const [jpeg] = await pdf(await samplePdf({ pages: 1, size: [50, 50] })).toImages({
      format: 'jpeg',
      dpi: 72,
    });
    if (!jpeg) throw new Error('No image');
    const bytes = await fromImages([jpeg.bytes]).save();
    const text = new TextDecoder('latin1').decode(bytes);
    expect(text).toContain('/DCTDecode');
  });

  it('builds a recipe with image inputs and no main PDF', async () => {
    const image = await png(20, 20);
    const recipe = fromImages([image], { fit: 'cover', pageSize: 'A5' }).toRecipe();
    expect(recipe.inputs).toEqual([{ id: 'input-1', kind: 'image' }]);
    expect(recipe.steps).toEqual([
      {
        op: 'fromImages',
        args: { fit: 'cover', pageSize: 'A5', images: [{ $input: 'input-1' }] },
      },
    ]);
    const result = await core.runRecipe(recipe, { inputs: { 'input-1': image } });
    expect(result.kind).toBe('pdf');
  });

  it('rejects files that are not images, HEIC included', async () => {
    const notImage = await rejection(fromImages([new Uint8Array([1, 2, 3, 4])]).save());
    expect(notImage.code).toBe('INVALID_INPUT');
    for (const [brand, message] of [
      ['heic', '@pdfbastion/heic'],
      ['avif', 'is AVIF'],
    ] as const) {
      const file = new Uint8Array(16);
      file.set([0, 0, 0, 16]);
      file.set(new TextEncoder().encode(`ftyp${brand}`), 4);
      const error = await rejection(fromImages([file]).save());
      expect([error.code, error.message]).toEqual([
        'UNSUPPORTED_FEATURE',
        expect.stringContaining(message),
      ]);
    }
    for (const start of ['II*\0', 'MM\0*']) {
      const error = await rejection(fromImages([new TextEncoder().encode(`${start}1234`)]).save());
      expect([error.code, error.message]).toEqual([
        'UNSUPPORTED_FEATURE',
        expect.stringContaining('@pdfbastion/tiff'),
      ]);
    }
    expect(() => fromImages([])).toThrow(/at least one image/);
  });

  it('rejects fromImages anywhere but first', async () => {
    const input = await samplePdf({ pages: 1 });
    const recipe = fromImages([await png(10, 10)]).toRecipe();
    const inputs = [{ id: 'main', kind: 'pdf' } as const, ...recipe.inputs];
    const steps = [{ op: 'repair', args: {} } as const, ...recipe.steps];
    const error = await rejection(
      runRecipe({ ...recipe, inputs, steps }, { inputs: { main: input, 'input-1': input } }),
    );
    expect(error.code).toBe('INVALID_RECIPE');
  });

  it('rejects margins that leave no room', async () => {
    const error = await rejection(
      fromImages([await png(10, 10)], { pageSize: { width: 100, height: 100 }, margin: 50 }).save(),
    );
    expect(error.code).toBe('INVALID_ARGUMENT');
  });
});

describe('wasm configuration', () => {
  const FILES: Readonly<Record<string, string>> = {
    'pdfium.wasm': '@embedpdf/pdfium/dist/pdfium.wasm',
    'squoosh_png_bg.wasm': '@jsquash/png/codec/pkg/squoosh_png_bg.wasm',
  };
  const fileUrl = (asset: string): URL =>
    new URL(`../node_modules/${FILES[asset] ?? asset}`, import.meta.url);

  it('asks wasm.resolve from the workers, for a URL or the bytes', async () => {
    await shutdownWorkerPool(); // fresh workers: no engine loaded yet
    const asked: string[] = [];
    configure({
      wasm: {
        resolve: async (asset) => {
          asked.push(asset);
          return asset === 'pdfium.wasm' ? fileUrl(asset) : fs.readFile(fileUrl(asset));
        },
      },
    });
    try {
      const images = await pdf(await samplePdf({ pages: 1, size: [72, 72] })).toImages({ dpi: 72 });
      expect(images).toHaveLength(1);
      expect(asked.sort()).toEqual(['pdfium.wasm', 'squoosh_png_bg.wasm']);
    } finally {
      resetConfig();
      await shutdownWorkerPool();
    }
  });

  it('fails with ENGINE_LOAD_FAILED when the asset cannot be located', async () => {
    await shutdownWorkerPool();
    configure({
      wasm: {
        resolve: () => {
          throw new Error('not deployed');
        },
      },
    });
    try {
      const error = await rejection(pdf(await samplePdf({ pages: 1 })).toImages());
      expect(error.code).toBe('ENGINE_LOAD_FAILED');
      expect(error.details).toMatchObject({ asset: 'pdfium.wasm' });
    } finally {
      resetConfig();
      await shutdownWorkerPool();
    }
  });
});
