/**
 * PDF Bastion plugin: create, fill and flatten PDF forms, add visual signatures. Register it with
 * `use(formsPlugin)`; the all-in-one `pdfbastion` package does it for you.
 *
 * @packageDocumentation
 */
import type { OperationDefinition, PdfBastionPlugin } from '@pdfbastion/core';
import { argsParser, type FormsOp, formsSchemas } from '@pdfbastion/core/internal';

import packageJson from '../package.json' with { type: 'json' };

function operation(op: FormsOp, load: OperationDefinition['load']): OperationDefinition {
  return { op, engine: 'pdf-lib', parse: argsParser(op, formsSchemas[op]), load };
}

/**
 * Implements `addFormFields`, `fillForm`, `flattenForm` and `signVisual` on the pdf-lib engine. The
 * implementations load on first use.
 *
 * @public
 */
export const formsPlugin: PdfBastionPlugin = {
  name: packageJson.name,
  version: packageJson.version,
  operations: [
    operation('addFormFields', async () => (await import('./create.ts')).addFormFields),
    operation('fillForm', async () => (await import('./fill.ts')).fillForm),
    operation('flattenForm', async () => (await import('./fill.ts')).flattenForm),
    operation('signVisual', async () => (await import('./sign.ts')).signVisual),
  ],
};
