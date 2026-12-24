/**
 * PDF Bastion plugin: read HEIC photos, those of iPhones and iPads. Register it with
 * `use(heicPlugin)`: `fromImages()`, `addImage()` and every operation that takes an image then
 * accept them. The all-in-one `pdfbastion` package does not include it: the decoder is large, and
 * under another license (LGPL-3.0).
 *
 * @packageDocumentation
 */
import type { PdfBastionPlugin } from '@pdfbastion/core';
import { heifFormat } from '@pdfbastion/core/internal';

import packageJson from '../package.json' with { type: 'json' };

/**
 * Turns HEIC files into JPEG, upright and in sRGB, before the operations read them; into PNG when
 * they have transparent areas. Photos are decoded in workers, several at once, with `libheif`,
 * loaded on first use.
 *
 * @public
 */
export const heicPlugin: PdfBastionPlugin = {
  name: packageJson.name,
  version: packageJson.version,
  operations: [],
  images: [
    {
      format: 'HEIC',
      accepts: (bytes) => heifFormat(bytes) === 'heic',
      load: async () => (await import('./convert.ts')).convertPhotos,
    },
  ],
};
