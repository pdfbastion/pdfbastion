/**
 * PDF Bastion plugin: add, remove and flatten PDF annotations. Register it with
 * `use(annotatePlugin)`; the all-in-one `pdfbastion` package does it for you.
 *
 * @packageDocumentation
 */
import type { OperationDefinition, PdfBastionPlugin } from '@pdfbastion/core';
import { annotateSchemas, type AnnotateOp, argsParser } from '@pdfbastion/core/internal';

import packageJson from '../package.json' with { type: 'json' };

function operation(op: AnnotateOp, load: OperationDefinition['load']): OperationDefinition {
  return { op, engine: 'pdf-lib', parse: argsParser<unknown>(op, annotateSchemas[op]), load };
}

/**
 * Implements `addAnnotation`, `removeAnnotations` and `flattenAnnotations` on the pdf-lib engine.
 * The implementations load on first use.
 *
 * @public
 */
export const annotatePlugin: PdfBastionPlugin = {
  name: packageJson.name,
  version: packageJson.version,
  operations: [
    operation('addAnnotation', async () => (await import('./add.ts')).addAnnotation),
    operation('removeAnnotations', async () => (await import('./remove.ts')).removeAnnotations),
    operation('flattenAnnotations', async () => (await import('./remove.ts')).flattenAnnotations),
  ],
};
