/**
 * The plugin `@pdfbastion/core` registers for itself: page operations and `fromImages` on the
 * pdf-lib engine, and the PDFium engine used to render pages (ADR 0002). Implementations and
 * engines are separate chunks, loaded on first use.
 */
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

/** @internal */
export const corePlugin: PdfBastionPlugin = {
  name: packageJson.name,
  version: packageJson.version,
  operations: (Object.keys(coreSchemas) as CoreOp[]).map(pdfLibOperation),
  engines: {
    'pdf-lib': async () => (await import('../engines/pdf-lib/adapter.ts')).pdfLibAdapter,
    pdfium: async () => (await import('../engines/pdfium/adapter.ts')).pdfiumAdapter,
  },
};
