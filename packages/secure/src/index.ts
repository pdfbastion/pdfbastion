/**
 * PDF Bastion plugin: password protection, true redaction and sanitization of PDFs, and digital
 * signatures: `addSignature()` signs, `verifySignatures()` checks. Register the plugin with
 * `use(securePlugin)`; the all-in-one `pdfbastion` package does it for you.
 *
 * @packageDocumentation
 */
import type { PdfBastionPlugin, PdfSource } from '@pdfbastion/core';
import { argsParser, checkOptions, RUN_OPTIONS, secureSchemas } from '@pdfbastion/core/internal';

import packageJson from '../package.json' with { type: 'json' };
import type { AddSignatureOptions } from './signatures/options.ts';
import type { SignatureReport, VerifyOptions } from './signatures/report.ts';

export type {
  AddSignatureOptions,
  ExternalSigner,
  SignatureAlgorithm,
  SignatureAppearance,
  SignerFile,
  TimestampFunction,
} from './signatures/options.ts';
export type {
  CertificateInfo,
  SignatureProblem,
  SignatureReport,
  TimestampReport,
  VerifyOptions,
} from './signatures/report.ts';

/**
 * Implements `protect` and `sanitize` on the pdf-lib engine, `redact` on PDFium then pdf-lib,
 * and `unlock` on whichever engine holds the document (ADR 0002). Implementations load on first use.
 *
 * - `protect`: AES-256 (default) or AES-128, user and owner passwords, permissions.
 * - `unlock`: removes the encryption of an input opened with one of its passwords. Both engines
 *   save decrypted, so the step only records the choice; the executor refuses to save an
 *   encrypted input without `unlock()` or `protect()`, and to unlock without a password.
 * - `redact`: removes text, image pixels and paths under areas and matched text with PDFium,
 *   draws boxes over them, then removes or cuts what matches outside the pages with pdf-lib.
 * - `sanitize`: removes metadata, JavaScript, embedded files, hidden layers (their content
 *   included), form actions, thumbnails and private application data; links on request.
 *
 * @public
 */
export const securePlugin: PdfBastionPlugin = {
  name: packageJson.name,
  version: packageJson.version,
  operations: [
    {
      op: 'protect',
      engine: 'pdf-lib',
      parse: argsParser<unknown>('protect', secureSchemas.protect),
      load: async () => (await import('./protect.ts')).protect,
    },
    {
      op: 'unlock',
      engine: 'pdf-lib',
      parse: argsParser<unknown>('unlock', secureSchemas.unlock),
      load: () => Promise.resolve({ run: () => Promise.resolve() }),
    },
    {
      op: 'redact',
      engine: 'pdfium',
      parse: argsParser<unknown>('redact', secureSchemas.redact),
      load: async () => (await import('./redact.ts')).redact,
      finish: {
        engine: 'pdf-lib',
        load: async () => (await import('./redact-finish.ts')).redactFinish,
      },
    },
    {
      op: 'sanitize',
      engine: 'pdf-lib',
      parse: argsParser<unknown>('sanitize', secureSchemas.sanitize),
      load: async () => (await import('./sanitize.ts')).sanitize,
    },
  ],
};

/**
 * Check the digital signatures of a PDF: one report per signed field, in form order; empty when
 * the document has none. Needs no `use()`.
 *
 * It checks that the signed bytes are unchanged (RSA and ECDSA, SHA-256 to SHA-512), whether
 * something was added after signing, and, when you pass `trusted`, that the signer's certificate
 * leads to one you trust. It works offline: it does **not** check whether a certificate was
 * revoked. The signing date is the one of the signer, unless the signature has a timestamp.
 *
 * @example
 * ```ts
 * const [report] = await verifySignatures(contract, { trusted: [companyRoot] });
 * if (report?.status !== 'valid') console.log(report?.problems);
 * ```
 *
 * @public
 */
export async function verifySignatures(
  input: PdfSource,
  options: VerifyOptions = {},
): Promise<SignatureReport[]> {
  checkOptions('verifySignatures()', options, ['password', 'trusted', ...RUN_OPTIONS]);
  const { verify } = await import('./signatures/verify.ts');
  return verify(input, options);
}

/**
 * Sign a PDF with a certificate, in the PAdES format. The signature is added after the bytes of the
 * file, so those it already has stay valid. Needs no `use()`.
 *
 * Sign last: any later change of the file shows as made after signing. An encrypted file cannot be
 * signed. The date is the one of this computer, unless you give `timestamp`, and who signed is only as sure as the certificate:
 * see the guide.
 *
 * @example
 * ```ts
 * const signed = await addSignature(contract, {
 *   signer: { p12: file, password },
 *   reason: 'I approve this contract',
 * });
 * ```
 *
 * @public
 */
export async function addSignature(
  input: PdfSource,
  options: AddSignatureOptions,
): Promise<Uint8Array<ArrayBuffer>> {
  const { sign } = await import('./signatures/sign.ts');
  return sign(input, options);
}
