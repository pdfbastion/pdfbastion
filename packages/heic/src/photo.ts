/** One HEIC file to one JPEG or PNG file. Runs in the workers of this package, or on the calling thread. */
import { PdfBastionError } from '@pdfbastion/core';
import { encodeImage } from '@pdfbastion/core/internal/pdf-lib';
import type { LibHeif } from 'libheif-js/libheif-wasm/libheif-bundle.mjs';

import { colorSpace, toSrgb } from './color.ts';

/** Largest photo decoded, in pixels: 200 MB in memory, like the other images. */
const MAX_PIXELS = 50_000_000;
/** Photos are already compressed: high enough not to see a second compression. */
const QUALITY = 92;

let engine: Promise<LibHeif> | undefined;

function loadEngine(): Promise<LibHeif> {
  engine ??= import('libheif-js/libheif-wasm/libheif-bundle.mjs')
    .then(({ default: load }) => load())
    .catch((cause: unknown) => {
      engine = undefined;
      throw new PdfBastionError('ENGINE_LOAD_FAILED', 'Cannot start the HEIC decoder.', {
        details: { engine: 'libheif' },
        cause,
      });
    });
  return engine;
}

interface Pixels {
  readonly data: Uint8ClampedArray<ArrayBuffer>;
  readonly width: number;
  readonly height: number;
}

function unreadable(reason: unknown): PdfBastionError {
  const text = typeof reason === 'string' && reason !== '' ? ` (${reason})` : '';
  return new PdfBastionError('INVALID_INPUT', `A HEIC image cannot be read${text}.`);
}

/** The main picture of a file, upright: the engine applies the orientation. */
async function decode(bytes: Uint8Array): Promise<Pixels> {
  const heif = await loadEngine();
  const context = heif.heif_context_alloc();
  let handle: object | undefined;
  try {
    const status = heif.heif_context_read_from_memory(context, bytes);
    if (status.code !== heif.heif_error_code.heif_error_Ok) throw unreadable(status.message);
    const found = heif.heif_js_context_get_primary_image_handle(context);
    if (!found || 'code' in found) throw unreadable(found?.message);
    handle = found;
    const width = heif.heif_image_handle_get_width(handle);
    const height = heif.heif_image_handle_get_height(handle);
    if (width * height > MAX_PIXELS) {
      throw new PdfBastionError(
        'LIMIT_EXCEEDED',
        `A HEIC image is ${width}×${height} pixels, above the ${MAX_PIXELS} pixel limit.`,
        { details: { limit: 'pixels', width, height, max: MAX_PIXELS } },
      );
    }
    const decoded = await heif.heif_js_decode_image2(
      handle,
      heif.heif_colorspace.heif_colorspace_RGB,
      heif.heif_chroma.heif_chroma_interleaved_RGBA,
    );
    if (!decoded || 'code' in decoded) throw unreadable(decoded?.message);
    try {
      const [channel] = decoded.channels;
      if (!channel || !(channel.width > 0 && channel.height > 0)) throw unreadable(undefined);
      const row = channel.width * 4;
      const data = new Uint8ClampedArray(row * channel.height);
      for (let y = 0; y < channel.height; y += 1) {
        const start = y * channel.stride;
        data.set(channel.data.subarray(start, start + row), y * row);
      }
      return { data, width: channel.width, height: channel.height };
    } finally {
      heif.heif_image_release(decoded.image);
    }
  } finally {
    if (handle) heif.heif_image_handle_release(handle);
    heif.heif_context_free(context);
  }
}

function isTransparent({ data }: Pixels): boolean {
  for (let i = 3; i < data.length; i += 4) if ((data[i] ?? 255) < 255) return true;
  return false;
}

/** @internal */
export async function convertPhoto(bytes: Uint8Array): Promise<Uint8Array<ArrayBuffer>> {
  const pixels = await decode(bytes);
  const space = colorSpace(bytes);
  if (space) toSrgb(pixels.data, space);
  return encodeImage(pixels, isTransparent(pixels) ? 'png' : 'jpeg', QUALITY);
}
