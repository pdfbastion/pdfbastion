/**
 * Pictures in formats that core does not read, turned into JPEG or PNG by plugins (HEIC, by
 * `@pdfbastion/heic`). This is done on the calling thread, where plugins are registered, before the
 * inputs go to a worker.
 */
import type { ImageConverter } from '../api/plugin.ts';
import { PdfBastionError } from '../errors.ts';
import type { WarningCode } from '../warnings.ts';
import { imageConverters } from './registry.ts';

interface Options {
  readonly signal?: AbortSignal | undefined;
  readonly warn?: ((code: WarningCode, message: string) => void) | undefined;
}

/**
 * The images of each file: those a plugin reads are converted, and may be several (the pages of a
 * TIFF file). Others are given back as they are.
 *
 * @internal
 */
export async function convertImages(
  images: readonly Uint8Array[],
  { signal = new AbortController().signal, warn = () => undefined }: Options = {},
): Promise<[Uint8Array, ...Uint8Array[]][]> {
  const out = images.map((bytes): [Uint8Array, ...Uint8Array[]] => [bytes]);
  for (const converter of imageConverters()) {
    const indexes = [...out.keys()].filter((i) => {
      const [bytes, second] = out[i] ?? [];
      return bytes !== undefined && second === undefined && converter.accepts(bytes);
    });
    if (indexes.length === 0) continue;
    const convert = await load(converter);
    const converted = await convert(
      indexes.map((i) => out[i]?.[0] ?? new Uint8Array()),
      { signal, warn },
    );
    for (const [n, i] of indexes.entries()) {
      const given = converted[n] ?? [];
      const [first, ...others] = given instanceof Uint8Array ? [given] : given;
      if (first === undefined) {
        throw new PdfBastionError('INVALID_INPUT', `A ${converter.format} file has no image.`);
      }
      out[i] = [first, ...others];
    }
  }
  return out;
}

async function load(converter: ImageConverter): ReturnType<ImageConverter['load']> {
  try {
    return await converter.load();
  } catch (cause) {
    throw new PdfBastionError(
      'ENGINE_LOAD_FAILED',
      `Cannot load what reads ${converter.format} images.`,
      { details: { format: converter.format }, cause },
    );
  }
}
