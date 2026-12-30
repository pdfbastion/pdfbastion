/**
 * PDF Bastion plugin: read TIFF files, those of scanners and fax services. Register it with
 * `use(tiffPlugin)`: `fromImages()` then makes one page of each page of a TIFF file, and every
 * operation that takes an image accepts them. The all-in-one `pdfbastion` package does not include
 * it, because its decoder is large to install.
 *
 * @packageDocumentation
 */
import type { PdfBastionPlugin } from '@pdfbastion/core';

import packageJson from '../package.json' with { type: 'json' };

import { isTiff } from './directories.ts';

/**
 * Turns the pages of TIFF files into PNG (black and white, or with a palette) or JPEG, upright and
 * in sRGB, before the operations read them. Files are read in workers, with `@imgalchemy/core`,
 * loaded on first use. A file with a page that cannot be read is refused whole.
 *
 * @public
 */
export const tiffPlugin: PdfBastionPlugin = {
  name: packageJson.name,
  version: packageJson.version,
  operations: [],
  images: [
    {
      format: 'TIFF',
      accepts: isTiff,
      load: async () => (await import('./convert.ts')).convertTiffs,
    },
  ],
};
