/**
 * Certificates given as files in an option.
 */
import { type BinaryInput, PdfBastionError } from '@pdfbastion/core';
import { readFile } from '@pdfbastion/core/internal';

import { type Certificate, readCertificates } from './certificate.ts';
import { DerError } from './der.ts';

/** Read certificates given in an option, which `name` says. */
export async function readCertificateFiles(
  inputs: readonly BinaryInput[],
  name: string,
): Promise<Certificate[]> {
  const out: Certificate[] = [];
  for (const [index, input] of inputs.entries()) {
    const bytes = await readFile(input);
    try {
      out.push(...readCertificates(bytes));
    } catch (cause) {
      if (!(cause instanceof DerError)) throw cause;
      throw new PdfBastionError(
        'INVALID_ARGUMENT',
        `${name}[${index}] is not a DER or PEM certificate.`,
        { cause },
      );
    }
  }
  return out;
}
