/**
 * Public types of `verifySignatures()`.
 */
import type { BinaryInput, PageNumber, RunOptions } from '@pdfbastion/core';

/** @public */
export interface VerifyOptions extends RunOptions {
  /** Password of an encrypted document, when it is not given with it: `{ input, password }`. */
  readonly password?: string;
  /**
   * Certificates you trust, DER or PEM: the roots or intermediates that issue your signers'
   * certificates, or a signer's own. Default none: the report then says nothing about trust.
   */
  readonly trusted?: readonly BinaryInput[];
}

/**
 * Why a signature is not `'valid'`. The first four prove it wrong (`'invalid'`); the others leave
 * it unconfirmed (`'unknown'`).
 *
 * - `INVALID_BYTE_RANGE`: the part of the file left out of the signature is not the signature alone.
 * - `DIGEST_MISMATCH`: the signed bytes were changed.
 * - `SIGNATURE_MISMATCH`: the signature was not made with the signer's key.
 * - `CERTIFICATE_MISMATCH`: the signature names another certificate than the one in the file.
 * - `CHANGED_AFTER_SIGNING`: content was added after signing (a later signature does that too).
 * - `CERTIFICATE_EXPIRED`: the signer's certificate was not valid at the signing date.
 * - `UNTRUSTED_SIGNER`: no chain of valid certificates leads to one of `trusted`.
 * - `UNSUPPORTED_ALGORITHM`: an algorithm not handled, or too weak (SHA-1, RSA under 2048 bits).
 * - `UNSUPPORTED_FORMAT`: a kind of signature not handled, such as a document timestamp.
 * - `NO_SIGNER_CERTIFICATE`: the file does not hold the signer's certificate.
 * - `UNREADABLE_SIGNATURE`: the signature is damaged.
 *
 * @public
 */
export type SignatureProblem =
  | 'INVALID_BYTE_RANGE'
  | 'DIGEST_MISMATCH'
  | 'SIGNATURE_MISMATCH'
  | 'CERTIFICATE_MISMATCH'
  | 'CHANGED_AFTER_SIGNING'
  | 'CERTIFICATE_EXPIRED'
  | 'UNTRUSTED_SIGNER'
  | 'UNSUPPORTED_ALGORITHM'
  | 'UNSUPPORTED_FORMAT'
  | 'NO_SIGNER_CERTIFICATE'
  | 'UNREADABLE_SIGNATURE';

/** The certificate of a signer, as written in it. @public */
export interface CertificateInfo {
  /** For example `CN=Ann Smith, O=Acme, C=FR`. Anyone can write any name: see `trusted`. */
  readonly subject: string;
  readonly issuer: string;
  /** Hexadecimal. */
  readonly serialNumber: string;
  readonly validFrom: Date;
  readonly validTo: Date;
}

/** The date of a signature, given by a timestamp authority. @public */
export interface TimestampReport {
  readonly time: Date;
  readonly authority?: CertificateInfo;
  /**
   * The timestamp is one of this signature, made with the key of `authority`. `false` when it is
   * wrong, damaged or of a kind not handled.
   */
  readonly intact: boolean;
  /**
   * Whether `authority` leads to one of `trusted`, and may give timestamps; `undefined` when no
   * certificate is given. Anyone can make a timestamp with any date: believe it only when `true`.
   */
  readonly trusted?: boolean;
}

/** One digital signature of a document. @public */
export interface SignatureReport {
  /** Name of the signature field. */
  readonly field?: string;
  readonly page?: PageNumber;
  /** Format of the signature: `'adbe.pkcs7.detached'`, `'ETSI.CAdES.detached'`… */
  readonly subFilter: string;
  /** Date claimed by the signer. `timestamp` may confirm it. */
  readonly signedAt?: Date;
  /**
   * The timestamp of the signature, when it has one that can be read. It does not change `status`,
   * but a trusted one gives the date at which the certificate of the signer must be valid.
   */
  readonly timestamp?: TimestampReport;
  readonly reason?: string;
  readonly signer?: CertificateInfo;
  /** The digest and the signature value match the signed bytes. */
  readonly intact: boolean;
  /** The signed bytes are the whole file. `false`: something was added after signing. */
  readonly coversWholeFile: boolean;
  /** Whether the signer's certificate leads to one of `trusted`; `undefined` when none given. */
  readonly trusted?: boolean;
  /**
   * - `'valid'`: the file is exactly as signed and, when `trusted` is given, by someone it
   *   covers. **Without `trusted`, this says nothing about who signed.**
   * - `'invalid'`: proven wrong.
   * - `'unknown'`: could not be confirmed. See `problems`.
   */
  readonly status: 'valid' | 'invalid' | 'unknown';
  /** Empty when the status is `'valid'`. */
  readonly problems: readonly SignatureProblem[];
}
