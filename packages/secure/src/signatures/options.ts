/**
 * Public types of `addSignature()`.
 */
import type {
  BinaryInput,
  PageNumber,
  Rect,
  RunOptions,
  SignVisualOptions,
} from '@pdfbastion/core';

/** A `.p12` or `.pfx` file: a private key with its certificates. @public */
export interface SignerFile {
  readonly p12: BinaryInput;
  /** Password of the file. Empty when it has none. */
  readonly password: string;
}

/**
 * How a signature is made, which depends on the key in the certificate: PKCS #1 v1.5 for RSA, and
 * the hash that goes with the curve for ECDSA (P-256, P-384, P-521).
 *
 * @public
 */
export type SignatureAlgorithm = 'RSA-SHA256' | 'ECDSA-SHA256' | 'ECDSA-SHA384' | 'ECDSA-SHA512';

/**
 * A signer whose key stays where it is: a card, a token, a signing service, or a `CryptoKey`.
 *
 * @public
 */
export interface ExternalSigner {
  /**
   * The signer's certificate first, then those of the authorities that issued it, DER or PEM. A PEM
   * file may hold several.
   */
  readonly certificates: readonly BinaryInput[];
  /**
   * Signs `data` and gives the value of the signature. `data` is to be hashed, then signed: a
   * service that takes a hash needs its SHA-256, 384 or 512, as `algorithm` says. An ECDSA value is
   * accepted in both usual forms: DER, or the two numbers side by side, as WebCrypto gives it.
   *
   * Your function may use the network; the library never does.
   */
  readonly sign: (
    data: Uint8Array<ArrayBuffer>,
    algorithm: SignatureAlgorithm,
  ) => Promise<Uint8Array | ArrayBuffer>;
}

/** What the page shows of a signature. @public */
export interface SignatureAppearance {
  /** An image or a typed name, as in `signVisual()`. */
  readonly signature: SignVisualOptions['signature'];
  /** Page of a new field. Not for a field that the document already has. */
  readonly page?: PageNumber;
  /** Place of a new field, as `page`. */
  readonly area?: Rect;
}

/**
 * Asks a timestamp authority (RFC 3161) for a proof that the signature exists now. Send `request`
 * to it with POST and the type `application/timestamp-query`, and give back the body of its answer.
 *
 * `request` holds a hash of the signature, and nothing of the document. Your function may use the
 * network; the library never does.
 *
 * @public
 */
export type TimestampFunction = (
  request: Uint8Array<ArrayBuffer>,
) => Promise<Uint8Array | ArrayBuffer>;

/** @public */
export interface AddSignatureOptions extends RunOptions {
  readonly signer: SignerFile | ExternalSigner;
  /**
   * An empty signature field of the document, or the name of a new one. Default: a new field,
   * `Signature1` or the next free number.
   */
  readonly field?: string;
  /** Default: the page shows nothing, the signature is in the file only. */
  readonly appearance?: SignatureAppearance;
  /** Why the document is signed, for example `I approve this contract`. */
  readonly reason?: string;
  /** Where the signer is, for example `Paris`. */
  readonly location?: string;
  /**
   * Adds the date of a timestamp authority (PAdES, level B-T). Default: the only date is the one of
   * this computer.
   */
  readonly timestamp?: TimestampFunction;
}
