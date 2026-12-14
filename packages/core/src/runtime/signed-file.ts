/**
 * Reading a file with its signatures, for `verifySignatures()` of `@pdfbastion/secure`. The PDF
 * is parsed in a worker, like any document; the bytes stay here to be hashed.
 */
import type { BinaryInput, PdfSource } from '../api/inputs.ts';
import { getConfig } from '../config.ts';
import type { StoredSignature } from '../engines/pdf-lib/reads.ts';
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
