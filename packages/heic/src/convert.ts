/** Converts photos in the workers of this package, or on the calling thread. */
import type { ImageConverterContext } from '@pdfbastion/core';
import { convertFiles, type WorkerScript } from '@pdfbastion/core/internal/worker';

const script: WorkerScript = {
  plugins: [],
  // Literal `new Worker(new URL(…, import.meta.url))` so bundlers (Vite, webpack, Rollup) detect
  // and emit the worker file.
  browser: () => new Worker(new URL('./worker.js', import.meta.url), { type: 'module' }),
  // Built: dist/worker.js next to this file. From source (tests; Node strips types): worker.ts.
  // Kept out of bundlers' sight, like core's own Node worker URL (see its runtime/pool.ts).
  node: () =>
    new globalThis.URL(
      import.meta.url.endsWith('.ts') ? './worker.ts' : './worker.js',
      import.meta.url,
    ),
};

/** @internal */
export async function convertPhotos(
  photos: readonly Uint8Array[],
  context: ImageConverterContext,
): Promise<Uint8Array[]> {
  const images = await convertFiles(photos, context, {
    format: 'HEIC',
    script,
    load: async () => {
      const { convertPhoto } = await import('./photo.ts');
      return async (bytes) => [await convertPhoto(bytes)];
    },
  });
  return images.flat();
}
