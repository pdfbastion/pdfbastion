/**
 * The plugin `@pdfbastion/core` registers for itself: page and content operations and
 * `fromImages` on the pdf-lib engine, `repair` on PDFium, and the PDFium engine used to render
 * pages and read text (ADR 0002). Implementations and
 * engines are separate chunks, loaded on first use.
 */
import * as z from 'zod/mini';

import packageJson from '../../package.json' with { type: 'json' };

import type { OperationDefinition, PdfBastionPlugin } from '../api/plugin.ts';
import { argsParser } from '../recipe/schema.ts';
import { coreSchemas, type CoreOp } from './core-schemas.ts';

function pdfLibOperation<K extends CoreOp>(op: K): OperationDefinition {
  return {
    op,
    engine: 'pdf-lib',
    parse: argsParser(op, coreSchemas[op]),
    load: async () => (await import('../engines/pdf-lib/operations.ts')).operations[op],
  };
}

/**
 * `repair`: PDFium rebuilds what it can of a damaged file (cross-reference table, offsets) when it
 * opens it; saving writes a clean file. A file PDFium refuses goes through `rescue()` first (see
 * `runtime/execute.ts`). The step itself has nothing left to do.
 */
const repair: OperationDefinition = {
  op: 'repair',
  engine: 'pdfium',
  parse: argsParser('repair', z.strictObject({})),
  load: () => Promise.resolve({ run: () => Promise.resolve() }),
};

/** `removeBlankPages`: PDFium draws the pages to find the blank ones, pdf-lib removes them. */
const removeBlankPages: OperationDefinition = {
  ...pdfLibOperation('removeBlankPages'),
  engine: 'pdfium',
  load: async () => (await import('../engines/pdfium/blank.ts')).findBlank,
  finish: { engine: 'pdf-lib', load: pdfLibOperation('removeBlankPages').load },
};

/** @internal */
export const corePlugin: PdfBastionPlugin = {
  name: packageJson.name,
  version: packageJson.version,
  operations: [
    ...(Object.keys(coreSchemas) as CoreOp[])
      .filter((op) => op !== 'removeBlankPages')
      .map(pdfLibOperation),
    removeBlankPages,
    repair,
  ],
  engines: {
    'pdf-lib': async () => (await import('../engines/pdf-lib/adapter.ts')).pdfLibAdapter,
    pdfium: async () => (await import('../engines/pdfium/adapter.ts')).pdfiumAdapter,
  },
};
