/**
 * The recognition engine, Tesseract compiled to WebAssembly (`tesseract-wasm`). Nothing else uses
 * that package, so another build of the engine can replace it.
 */
import { PdfBastionError } from '@pdfbastion/core';
import { wasmBytes } from '@pdfbastion/core/internal/worker';
import type { OCREngine } from 'tesseract-wasm';

import { type HocrLine, parseHocr } from './hocr.ts';

/** RGBA pixels, rows top to bottom. @internal */
export interface Picture {
  readonly data: Uint8ClampedArray;
  readonly width: number;
  readonly height: number;
}

/** Location of an engine file: literal URLs, so that bundlers emit both files. */
function packaged(file: 'tesseract-core.wasm' | 'tesseract-core-fallback.wasm'): URL {
  // From source (tests; Node strips types), the files are those of the last build.
  if (import.meta.url.endsWith('.ts')) {
    return new globalThis.URL(`../dist/wasm/${file}`, import.meta.url);
  }
  return file === 'tesseract-core.wasm'
    ? new URL('./wasm/tesseract-core.wasm', import.meta.url)
    : new URL('./wasm/tesseract-core-fallback.wasm', import.meta.url);
}

/** @internal */
export class Recognizer {
  readonly #engine: OCREngine;

  private constructor(engine: OCREngine) {
    this.#engine = engine;
  }

  /** @param language Content of a Tesseract language file. */
  static async create(language: Uint8Array): Promise<Recognizer> {
    const { createOCREngine, supportsFastBuild } = await import('tesseract-wasm');
    const file = supportsFastBuild() ? 'tesseract-core.wasm' : 'tesseract-core-fallback.wasm';
    const wasmBinary = await wasmBytes(file, packaged(file));
    let engine: OCREngine;
    try {
      engine = await createOCREngine(wasmBinary === undefined ? {} : { wasmBinary });
    } catch (cause) {
      throw new PdfBastionError('ENGINE_LOAD_FAILED', 'Cannot start the recognition engine.', {
        details: { engine: 'tesseract' },
        cause,
      });
    }
    try {
      engine.loadModel(language);
    } catch (cause) {
      engine.destroy();
      throw new PdfBastionError(
        'INVALID_ARGUMENT',
        'ocr: "language" is not a language file that Tesseract 5 can read.',
        { details: { path: 'language' }, cause },
      );
    }
    return new Recognizer(engine);
  }

  /** The lines of text in a picture, upright. */
  read(picture: Picture, dpi: number): HocrLine[] {
    // Without it, the engine guesses the resolution and says so on the console.
    this.#engine.setVariable('user_defined_dpi', String(Math.max(70, Math.round(dpi))));
    this.#engine.loadImage(picture);
    try {
      return parseHocr(this.#engine.getHOCR());
    } finally {
      this.#engine.clearImage();
    }
  }

  close(): void {
    this.#engine.destroy();
  }
}
