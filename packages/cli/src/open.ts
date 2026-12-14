/**
 * Opens the PDF a command changes, with its `--password` and `--unlock` options.
 */
import { pdf, type PdfInput, type PdfPipeline } from '@pdfbastion/core';

/** Options of the commands that write a PDF from one that may be encrypted. @internal */
export const ENCRYPTION_OPTIONS: {
  readonly password: { readonly type: 'string' };
  readonly unlock: { readonly type: 'boolean' };
} = {
  password: { type: 'string' },
  unlock: { type: 'boolean' },
};

/**
 * A pipeline on the input. Its encryption is only removed on request (`--unlock`): without it, the
 * library refuses to write an encrypted file.
 *
 * @internal
 */
export function open(
  input: PdfInput,
  options: { readonly password?: string | undefined; readonly unlock?: boolean | undefined },
): PdfPipeline {
  const pipeline = pdf(input, options.password === undefined ? {} : { password: options.password });
  return options.unlock === true ? pipeline.unlock() : pipeline;
}
