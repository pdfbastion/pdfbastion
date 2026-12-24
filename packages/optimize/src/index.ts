/**
 * PDF Bastion plugin: compress PDFs, and turn them to grayscale. Register it with `use(optimizePlugin)`; the all-in-one
 * `pdfbastion` package does it for you.
 *
 * @packageDocumentation
 */
import type { PdfBastionPlugin } from '@pdfbastion/core';
import { argsParser, optimizeSchemas } from '@pdfbastion/core/internal';

import packageJson from '../package.json' with { type: 'json' };

/**
 * Implements `compress` on the pdf-lib engine: images re-encoded with MozJPEG and downsampled to
 * the target resolution, unused objects dropped. Implements `grayscale` on the same engine. The
 * implementations and the JPEG codec load on first use.
 *
 * @public
 */
export const optimizePlugin: PdfBastionPlugin = {
  name: packageJson.name,
  version: packageJson.version,
  operations: [
    {
      op: 'compress',
      engine: 'pdf-lib',
      parse: argsParser<unknown>('compress', optimizeSchemas.compress),
      load: async () => (await import('./compress.ts')).compress,
    },
    {
      op: 'grayscale',
      engine: 'pdf-lib',
      parse: argsParser<unknown>('grayscale', optimizeSchemas.grayscale),
      load: async () => (await import('./grayscale.ts')).grayscale,
    },
  ],
};
