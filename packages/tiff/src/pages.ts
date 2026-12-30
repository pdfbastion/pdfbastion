/** One TIFF file to one JPEG or PNG file for each page. Runs in the workers of this package, or on the calling thread. */
import type { Converter } from '@imgalchemy/core';
import { PdfBastionError } from '@pdfbastion/core';
import { encodeBlackAndWhite, encodeImage, encodeJpeg } from '@pdfbastion/core/internal/pdf-lib';
import { type ConvertFile, getConfig } from '@pdfbastion/core/internal/worker';

import { readDirectories, type TiffPage } from './directories.ts';

/** Largest page decoded, in pixels: 200 MB in memory, like the other images. */
const MAX_PIXELS = 50_000_000;
/** Scans may already be compressed: high enough not to see a second compression. */
const QUALITY = 92;

let engine: Promise<Converter> | undefined;

function loadEngine(): Promise<Converter> {
  // Already in a worker, or without workers by choice: it must not start its own.
  engine ??= import('@imgalchemy/core')
    .then(({ createConverter }) => createConverter({ workers: 0 }))
    .catch((cause: unknown) => {
      engine = undefined;
      throw new PdfBastionError('ENGINE_LOAD_FAILED', 'Cannot load the TIFF decoder.', {
        details: { engine: '@imgalchemy/core' },
        cause,
      });
    });
  return engine;
}

function unreadable(page: TiffPage, index: number, cause: unknown): PdfBastionError {
  const details = { page: index + 1 };
  if (page.kind === 'cmyk') {
    return new PdfBastionError(
      'UNSUPPORTED_FEATURE',
      `Page ${index + 1} of a TIFF file is in CMYK, which is not read here: convert it to RGB first.`,
      { details, cause },
    );
  }
  return new PdfBastionError(
    'INVALID_INPUT',
    `Page ${index + 1} of a TIFF file cannot be read. No page of this file is used.`,
    { details, cause },
  );
}

function isTransparent(data: Uint8ClampedArray): boolean {
  for (let i = 3; i < data.length; i += 4) if ((data[i] ?? 255) < 255) return true;
  return false;
}

/** @internal */
export const convertPages: ConvertFile = async (bytes, check) => {
  const pages = readDirectories(bytes);
  const { maxPages } = getConfig().limits;
  if (pages.length > maxPages) {
    throw new PdfBastionError(
      'LIMIT_EXCEEDED',
      `A TIFF file has ${pages.length} pages, above limits.maxPages (${maxPages}).`,
      { details: { limit: 'maxPages', pages: pages.length, max: maxPages } },
    );
  }
  for (const [index, { width, height }] of pages.entries()) {
    if (width * height <= MAX_PIXELS) continue;
    throw new PdfBastionError(
      'LIMIT_EXCEEDED',
      `Page ${index + 1} of a TIFF file is ${width}×${height} pixels, above the ${MAX_PIXELS} pixel limit.`,
      { details: { limit: 'pixels', page: index + 1, width, height, max: MAX_PIXELS } },
    );
  }
  const converter = await loadEngine();
  const out: Uint8Array<ArrayBuffer>[] = [];
  // One after the other: a decoded page takes much more memory than its file.
  for (const [index, page] of pages.entries()) {
    await check();
    let pixels;
    try {
      ({ pixels } = await converter.decode(bytes, { from: 'tiff', page: page.number }));
    } catch (cause) {
      throw unreadable(page, index, cause);
    }
    // Sharp edges stay sharp in a PNG.
    if (page.kind === 'line' || isTransparent(pixels.data)) {
      out.push((await encodeBlackAndWhite(pixels)) ?? (await encodeImage(pixels, 'png', QUALITY)));
    } else out.push(await encodeJpeg(pixels, QUALITY, page.kind === 'gray'));
  }
  return out;
};
