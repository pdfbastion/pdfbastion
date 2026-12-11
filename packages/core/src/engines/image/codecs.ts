/**
 * Image codecs (spec §6 "IMG"): PNG, JPEG (MozJPEG) and WebP encoders, and the WebP and JPEG
 * decoders, from jSquash. The same WASM builds run in browsers, workers and Node, so a page renders to the
 * same bytes everywhere. Each codec is loaded on first use.
 */
import type { ImageFormat } from '../../api/results.ts';
import { PdfBastionError } from '../../errors.ts';
import { compileWasm, wasmBytes } from '../wasm.ts';

/** Non-premultiplied RGBA pixels, 4 bytes per pixel, rows top to bottom. @internal */
export interface RgbaImage {
  readonly data: Uint8ClampedArray;
  readonly width: number;
  readonly height: number;
}

/** WebP's own limit, also applied to decoded images (decompression bombs). @internal */
export const MAX_WEBP_SIDE = 16_383;

/** `grayscale`: JPEG only, one gray channel (from the red one: give it gray pixels). */
type Encoder = (image: RgbaImage, quality: number, grayscale?: boolean) => Promise<ArrayBuffer>;

/** MozJPEG's `color_space` for one gray channel. */
const MOZJPEG_GRAYSCALE = 1;

/** Compiled WASM module of an asset, or `undefined` to let the codec load its own file. */
async function wasmModule(
  asset: string,
  packagePath: string,
): Promise<WebAssembly.Module | undefined> {
  const bytes = await wasmBytes(asset, packagePath);
  return bytes === undefined ? undefined : compileWasm(bytes);
}

function loadFailed(codec: string, cause: unknown): PdfBastionError {
  if (cause instanceof PdfBastionError) return cause;
  return new PdfBastionError('ENGINE_LOAD_FAILED', `Cannot load the ${codec} codec.`, {
    details: { codec },
    cause,
  });
}

const encoders = new Map<ImageFormat, Promise<Encoder>>();

async function loadPng(): Promise<Encoder> {
  const codec = await import('@jsquash/png/encode.js');
  await codec.init(
    await wasmModule('squoosh_png_bg.wasm', '@jsquash/png/codec/pkg/squoosh_png_bg.wasm'),
  );
  return (image) => codec.default(image as ImageData);
}

async function loadJpeg(): Promise<Encoder> {
  const codec = await import('@jsquash/jpeg/encode.js');
  const module = await wasmModule('mozjpeg_enc.wasm', '@jsquash/jpeg/codec/enc/mozjpeg_enc.wasm');
  // `init(module)` also accepts a compiled module (jSquash ≥ 1.4); the typings only list overrides.
  const init = codec.init as (module?: WebAssembly.Module) => Promise<void>;
  await (module === undefined ? init() : init(module));
  return (image, quality, grayscale = false) =>
    codec.default(
      image as ImageData,
      grayscale ? { quality, color_space: MOZJPEG_GRAYSCALE } : { quality },
    );
}

async function loadWebp(): Promise<Encoder> {
  const codec = await import('@jsquash/webp/encode.js');
  // jSquash picks the SIMD build when the runtime supports it: hand it the matching module.
  const simd = await wasmBytes('webp_enc_simd.wasm', '@jsquash/webp/codec/enc/webp_enc_simd.wasm');
  let module: WebAssembly.Module | undefined;
  if (simd !== undefined) {
    module = WebAssembly.validate(simd)
      ? await compileWasm(simd)
      : await wasmModule('webp_enc.wasm', '@jsquash/webp/codec/enc/webp_enc.wasm');
  }
  const init = codec.init as (module?: WebAssembly.Module) => Promise<unknown>;
  await (module === undefined ? init() : init(module));
  return (image, quality) => codec.default(image as ImageData, { quality });
}

const LOADERS: Readonly<Record<ImageFormat, () => Promise<Encoder>>> = {
  png: loadPng,
  jpeg: loadJpeg,
  webp: loadWebp,
};

function encoder(format: ImageFormat): Promise<Encoder> {
  let loading = encoders.get(format);
  if (!loading) {
    loading = LOADERS[format]().catch((cause: unknown) => {
      encoders.delete(format);
      throw loadFailed(format.toUpperCase(), cause);
    });
    encoders.set(format, loading);
  }
  return loading;
}

/**
 * Encode RGBA pixels. PNG is lossless and keeps the alpha channel; JPEG has no alpha (composite a
 * background first); WebP keeps alpha.
 *
 * @param quality 1–100, ignored for PNG.
 * @internal
 */
export async function encodeImage(
  image: RgbaImage,
  format: ImageFormat,
  quality: number,
): Promise<Uint8Array<ArrayBuffer>> {
  if (format === 'webp' && (image.width > MAX_WEBP_SIDE || image.height > MAX_WEBP_SIDE)) {
    throw new PdfBastionError(
      'LIMIT_EXCEEDED',
      `WebP images are at most ${MAX_WEBP_SIDE} pixels wide and high (got ${image.width}×${image.height}).`,
      {
        details: {
          limit: 'webpSide',
          max: MAX_WEBP_SIDE,
          width: image.width,
          height: image.height,
        },
      },
    );
  }
  const encode = await encoder(format);
  let buffer: ArrayBuffer;
  try {
    buffer = await encode(image, quality);
  } catch (cause) {
    throw new PdfBastionError('INTERNAL', `${format.toUpperCase()} encoding failed.`, { cause });
  }
  return new Uint8Array(buffer);
}

/**
 * Encode RGBA pixels as a JPEG with one gray channel (`grayscale`) or in color. Alpha is ignored.
 *
 * @internal
 */
export async function encodeJpeg(
  image: RgbaImage,
  quality: number,
  grayscale: boolean,
): Promise<Uint8Array<ArrayBuffer>> {
  const encode = await encoder('jpeg');
  try {
    return new Uint8Array(await encode(image, quality, grayscale));
  } catch (cause) {
    throw new PdfBastionError('INTERNAL', 'JPEG encoding failed.', { cause });
  }
}

let jpegDecoder: Promise<(bytes: ArrayBuffer) => Promise<ImageData>> | undefined;

async function loadJpegDecoder(): Promise<(bytes: ArrayBuffer) => Promise<ImageData>> {
  const codec = await import('@jsquash/jpeg/decode.js');
  const module = await wasmModule('mozjpeg_dec.wasm', '@jsquash/jpeg/codec/dec/mozjpeg_dec.wasm');
  const init = codec.init as (module?: WebAssembly.Module) => Promise<void>;
  await (module === undefined ? init() : init(module));
  return (bytes) => codec.default(bytes);
}

/**
 * Decode a baseline or progressive JPEG (gray or color) to RGBA, ignoring EXIF orientation. The
 * caller checks the frame size first. Throws `INVALID_INPUT` when it cannot be decoded.
 *
 * @internal
 */
export async function decodeJpeg(bytes: Uint8Array): Promise<RgbaImage> {
  jpegDecoder ??= loadJpegDecoder().catch((cause: unknown) => {
    jpegDecoder = undefined;
    throw loadFailed('JPEG', cause);
  });
  const decode = await jpegDecoder;
  let image: ImageData;
  try {
    image = await decode(bytes.slice().buffer);
  } catch (cause) {
    throw new PdfBastionError('INVALID_INPUT', 'The JPEG image cannot be decoded.', { cause });
  }
  return { data: image.data, width: image.width, height: image.height };
}

let webpDecoder: Promise<(bytes: ArrayBuffer) => Promise<ImageData>> | undefined;

async function loadWebpDecoder(): Promise<(bytes: ArrayBuffer) => Promise<ImageData>> {
  const codec = await import('@jsquash/webp/decode.js');
  const module = await wasmModule('webp_dec.wasm', '@jsquash/webp/codec/dec/webp_dec.wasm');
  const init = codec.init as (module?: WebAssembly.Module) => Promise<void>;
  await (module === undefined ? init() : init(module));
  return (bytes) => codec.default(bytes);
}

/**
 * Decode a WebP file to RGBA. The caller checks the header size first (`webpSize`).
 *
 * @internal
 */
export async function decodeWebp(bytes: Uint8Array): Promise<RgbaImage> {
  webpDecoder ??= loadWebpDecoder().catch((cause: unknown) => {
    webpDecoder = undefined;
    throw loadFailed('WebP', cause);
  });
  const decode = await webpDecoder;
  let image: ImageData;
  try {
    image = await decode(bytes.slice().buffer);
  } catch (cause) {
    throw new PdfBastionError('INVALID_INPUT', 'The WebP image cannot be decoded.', { cause });
  }
  return { data: image.data, width: image.width, height: image.height };
}
