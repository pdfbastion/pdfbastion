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

/** The images, those that a plugin reads converted. Others are given back as they are. @internal */
export async function convertImages(
  images: readonly Uint8Array[],
  { signal = new AbortController().signal, warn = () => undefined }: Options = {},
): Promise<Uint8Array[]> {
  const out = [...images];
  for (const converter of imageConverters()) {
    const indexes = [...out.keys()].filter((i) => {
      const bytes = out[i];
      return bytes !== undefined && converter.accepts(bytes);
    });
    if (indexes.length === 0) continue;
    const convert = await load(converter);
    const converted = await convert(
      indexes.map((i) => out[i] ?? new Uint8Array()),
      { signal, warn },
    );
    for (const [n, i] of indexes.entries()) out[i] = converted[n] ?? new Uint8Array();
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
