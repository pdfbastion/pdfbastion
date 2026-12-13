/**
 * PDF Bastion plugin: make scanned PDFs searchable (OCR). Register it with `use(ocrPlugin)`. The
 * all-in-one `pdfbastion` package does not include it: the recognition engine is large.
 *
 * @packageDocumentation
 */
import type { PdfBastionPlugin } from '@pdfbastion/core';
import { argsParser, ocrSchemas } from '@pdfbastion/core/internal';

import packageJson from '../package.json' with { type: 'json' };

/**
 * Implements `ocr`: pages are rendered with PDFium, read with Tesseract, and the words written
 * over them as invisible text. Pages are read in workers, several at once. The engine loads on
 * first use; the language file is given by the caller.
 *
 * @public
 */
export const ocrPlugin: PdfBastionPlugin = {
  name: packageJson.name,
  version: packageJson.version,
  operations: [
    {
      op: 'ocr',
      engine: 'pdfium',
      parse: argsParser<unknown>('ocr', ocrSchemas.ocr),
      load: async () => (await import('./ocr.ts')).ocr,
      finish: {
        engine: 'pdf-lib',
        load: async () => (await import('./text-layer.ts')).writeTextLayer,
      },
    },
  ],
};
