/**
 * PDF Bastion plugin: add, remove, flatten and import PDF annotations, and
 * `exportXfdf()`, which writes them to an XFDF file. Register the plugin with
 * `use(annotatePlugin)`; the all-in-one `pdfbastion` package does it for you.
 *
 * @packageDocumentation
 */
import type {
  OperationDefinition,
  PageSelection,
  PdfBastionPlugin,
  PdfSource,
  RunOptions,
} from '@pdfbastion/core';
import {
  annotateSchemas,
  type AnnotateOp,
  argsParser,
  checkOptions,
  RUN_OPTIONS,
} from '@pdfbastion/core/internal';

import packageJson from '../package.json' with { type: 'json' };

function operation(op: AnnotateOp, load: OperationDefinition['load']): OperationDefinition {
  return { op, engine: 'pdf-lib', parse: argsParser<unknown>(op, annotateSchemas[op]), load };
}

/**
 * Implements `addAnnotations`, `removeAnnotations`, `flattenAnnotations` and `importXfdf` on the
 * pdf-lib engine. The implementations load on first use.
 *
 * @public
 */
export const annotatePlugin: PdfBastionPlugin = {
  name: packageJson.name,
  version: packageJson.version,
  operations: [
    operation('addAnnotations', async () => (await import('./add.ts')).addAnnotations),
    operation('removeAnnotations', async () => (await import('./remove.ts')).removeAnnotations),
    operation('flattenAnnotations', async () => (await import('./remove.ts')).flattenAnnotations),
    operation('importXfdf', async () => (await import('./xfdf/import.ts')).importXfdf),
  ],
};

/** @public */
export interface ExportXfdfOptions extends RunOptions {
  /** Default all. */
  readonly pages?: PageSelection;
  /**
   * Types to export, named as in `removeAnnotations`: `highlight`, `underline`, `strikeout`,
   * `squiggly`, `note`, `freeText`, `ink`, `square`, `circle`, `line`, `polygon`, `polyLine`.
   * Default all of these.
   */
  readonly types?: readonly string[];
}

/**
 * Write the annotations of a PDF to an XFDF file, the XML format PDF applications exchange
 * comments in. `importXfdf()` reads it back. Needs no `use()`.
 *
 * Authors, dates and answers are part of it. Stamps, links, attached files and sounds are left out,
 * with an `ANNOTATION_NOT_EXCHANGED` warning: XFDF does not carry them between applications.
 *
 * @example
 * ```ts
 * const xfdf = await exportXfdf(reviewed);
 * const merged = await pdf(original).importXfdf({ xfdf }).save();
 * ```
 *
 * @public
 */
export async function exportXfdf(
  input: PdfSource,
  options: ExportXfdfOptions = {},
): Promise<string> {
  checkOptions('exportXfdf()', options, ['pages', 'types', ...RUN_OPTIONS]);
  const { writeXfdf } = await import('./xfdf/export.ts');
  return writeXfdf(input, options);
}
