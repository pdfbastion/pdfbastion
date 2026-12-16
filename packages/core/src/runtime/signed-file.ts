/**
 * Reading a file with its signatures, for `verifySignatures()` of `@pdfbastion/secure`. The PDF
 * is parsed in a worker, like any document; the bytes stay here to be hashed. And opening one to
 * sign it, for `addSignature()`.
 */
import type { BinaryInput, PdfSource } from '../api/inputs.ts';
import { getConfig } from '../config.ts';
import type { PdfLibDocument } from '../engines/pdf-lib/document.ts';
import type { StoredSignature } from '../engines/pdf-lib/reads.ts';
import { isPdfBastionError, PdfBastionError } from '../errors.ts';
import { named } from './open-input.ts';
import { readInput } from './read-input.ts';

/** @internal */
export interface SignedFile {
  readonly bytes: Uint8Array;
  readonly signatures: readonly StoredSignature[];
}

/** The bytes of any input, within `limits.maxInputBytes`. @internal */
export async function readFile(input: BinaryInput): Promise<Uint8Array> {
  return (await readInput(input, getConfig().limits.maxInputBytes)).bytes;
}

/** @internal */
export async function openSignedFile(
  source: PdfSource,
  password: string | undefined,
  signal: AbortSignal | undefined,
): Promise<SignedFile> {
  const { input, password: own } = named(source);
  const bytes = await readFile(input);
  const { openBackend } = await import('./open-document.ts');
  const backend = await openBackend(bytes, own ?? password);
  try {
    const answer = await backend.call({ method: 'signatures' }, signal);
    return { bytes, signatures: answer as StoredSignature[] };
  } finally {
    backend.close();
  }
}

/** A document to add a signature to, on the calling thread, and its bytes. @internal */
export async function openForSigning(
  source: PdfSource,
): Promise<{ readonly bytes: Uint8Array; readonly doc: PdfLibDocument }> {
  const { input } = named(source);
  const { limits } = getConfig();
  const bytes = await readFile(input);
  const { pdfLibAdapter } = await import('../engines/pdf-lib/adapter.ts');
  let doc: PdfLibDocument;
  try {
    doc = await pdfLibAdapter.open(bytes, { incremental: true });
  } catch (cause) {
    if (!isPdfBastionError(cause, 'UNSUPPORTED_FEATURE')) throw cause;
    throw new PdfBastionError(
      'UNSUPPORTED_FEATURE',
      'An encrypted PDF cannot be signed: remove its encryption first, with unlock().',
      { cause },
    );
  }
  const pages = pdfLibAdapter.pageCount(doc);
  if (pages > limits.maxPages) {
    throw new PdfBastionError(
      'LIMIT_EXCEEDED',
      `Document has ${pages} pages, above limits.maxPages (${limits.maxPages}).`,
      { details: { limit: 'maxPages', pages, max: limits.maxPages } },
    );
  }
  return { bytes, doc };
}
