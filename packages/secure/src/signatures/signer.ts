/**
 * The signer of `addSignature()`: its certificates, and how to get a signature with its key.
 */
import { type BinaryInput, PdfBastionError } from '@pdfbastion/core';
import { checkOptions, readFile } from '@pdfbastion/core/internal';

import {
  type Certificate,
  completeKey,
  type Hash,
  keyOf,
  maySign,
  validAt,
  verifySignature,
} from './certificate.ts';
import { readCertificateFiles } from './certificate-files.ts';
import { DerError, encodeDer, encodeInteger, encodeOid, readDer, sameBytes, TAG } from './der.ts';
import type { AddSignatureOptions, SignatureAlgorithm } from './options.ts';
import { readKeyFile } from './pkcs12.ts';

/** How to sign with a kind of key. */
interface Scheme {
  readonly name: SignatureAlgorithm;
  readonly hash: Hash;
  /** The AlgorithmIdentifier written in the signature. */
  readonly identifier: Uint8Array<ArrayBuffer>;
  /** For WebCrypto: to import the key, and to sign. */
  readonly parameters: RsaHashedImportParams | (EcKeyImportParams & EcdsaParams);
}

const ecdsa = (namedCurve: string, hash: Hash, oid: string): Scheme => ({
  name: `ECDSA-${hash.replace('-', '')}` as SignatureAlgorithm,
  hash,
  identifier: encodeDer(TAG.sequence, encodeOid(oid)),
  parameters: { name: 'ECDSA', namedCurve, hash },
});

const SCHEMES: Readonly<Record<string, Scheme>> = {
  RSA: {
    name: 'RSA-SHA256',
    hash: 'SHA-256',
    identifier: encodeDer(
      TAG.sequence,
      encodeOid('1.2.840.113549.1.1.11'),
      encodeDer(0x05), // NULL
    ),
    parameters: { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
  },
  'P-256': ecdsa('P-256', 'SHA-256', '1.2.840.10045.4.3.2'),
  'P-384': ecdsa('P-384', 'SHA-384', '1.2.840.10045.4.3.3'),
  'P-521': ecdsa('P-521', 'SHA-512', '1.2.840.10045.4.3.4'),
};

export interface Signer {
  readonly certificate: Certificate;
  /** The signer's first, then those that issued it. */
  readonly certificates: readonly Certificate[];
  readonly hash: Hash;
  readonly identifier: Uint8Array;
  /** The value of a signature of `data`, checked with the certificate. */
  readonly sign: (data: Uint8Array<ArrayBuffer>) => Promise<Uint8Array>;
}

function invalid(message: string, cause?: unknown): PdfBastionError {
  return new PdfBastionError('INVALID_ARGUMENT', `addSignature(): ${message}`, { cause });
}

function schemeFor(certificate: Certificate): Scheme {
  const scheme = SCHEMES[keyOf(certificate) ?? ''];
  if (scheme) return scheme;
  throw new PdfBastionError(
    'UNSUPPORTED_FEATURE',
    "addSignature(): the key of the signer's certificate is not supported. Supported: RSA, and ECDSA with P-256, P-384 or P-521.",
  );
}

/** Refuse a certificate whose signatures would be reported as wrong. */
function checkCertificate(certificate: Certificate): void {
  const now = new Date();
  if (!validAt(certificate, now)) {
    const [word, date] =
      certificate.validTo < now
        ? ['expired on', certificate.validTo]
        : ['is not valid before', certificate.validFrom];
    throw invalid(`the signer's certificate ${word} ${date.toISOString().slice(0, 10)}.`);
  }
  if (!maySign(certificate)) {
    throw invalid("the signer's certificate does not allow signing documents.");
  }
}

/** An ECDSA value in DER: the two numbers may be given side by side. */
function ecdsaForms(value: Uint8Array): Uint8Array[] {
  const half = value.length / 2;
  const sideBySide = Number.isInteger(half)
    ? [
        encodeDer(
          TAG.sequence,
          encodeInteger(value.subarray(0, half)),
          encodeInteger(value.subarray(half)),
        ),
      ]
    : [];
  return [value, ...sideBySide];
}

/** `value` as it is written in the file, if it is a signature of `data` by `certificate`. */
async function checkedValue(
  certificate: Certificate,
  scheme: Scheme,
  data: Uint8Array<ArrayBuffer>,
  value: Uint8Array,
): Promise<Uint8Array | undefined> {
  const forms = scheme.parameters.name === 'ECDSA' ? ecdsaForms(value) : [value];
  for (const form of forms) {
    try {
      if (await verifySignature(certificate, readDer(scheme.identifier), form, data)) return form;
    } catch (error) {
      if (!(error instanceof DerError)) throw error;
    }
  }
  return undefined;
}

type SignFunction = (data: Uint8Array<ArrayBuffer>, scheme: Scheme) => Promise<Uint8Array>;

function signerOf(certificates: readonly Certificate[], sign: SignFunction): Signer {
  const [certificate] = certificates;
  if (!certificate) throw invalid('signer.certificates is empty.');
  checkCertificate(certificate);
  const scheme = schemeFor(certificate);
  return {
    certificate,
    certificates,
    hash: scheme.hash,
    identifier: scheme.identifier,
    sign: async (data) => {
      const value = await checkedValue(certificate, scheme, data, await sign(data, scheme));
      if (value) return value;
      throw new PdfBastionError(
        'SIGNER_FAILED',
        "addSignature(): the signature was not made with the key of the signer's certificate.",
      );
    },
  };
}

/** The certificates that lead from `leaf` to its root, among `others`. */
function chainOf(leaf: Certificate, others: readonly Certificate[]): Certificate[] {
  const chain = [leaf];
  for (;;) {
    const last = chain.at(-1) ?? leaf;
    const issuer = others.find(
      (other) =>
        sameBytes(other.subject, last.issuer) &&
        !chain.some((known) => sameBytes(known.bytes, other.bytes)),
    );
    if (!issuer) return chain;
    chain.push(issuer);
  }
}

/** The key and the certificate of a `.p12` file that go together. */
async function fromFile(file: BinaryInput, password: string): Promise<Signer> {
  const { keys, certificates } = await readKeyFile(await readFile(file), password);
  if (keys.length === 0) throw invalid('signer.p12 has no private key.');
  const { subtle } = globalThis.crypto;
  const probe = new TextEncoder().encode('PDF Bastion');
  for (const certificate of certificates) {
    const scheme = SCHEMES[keyOf(certificate) ?? ''];
    if (!scheme) continue;
    const sign = (key: CryptoKey) => async (data: Uint8Array<ArrayBuffer>) =>
      new Uint8Array(await subtle.sign(scheme.parameters, key, data));
    for (const pkcs8 of keys) {
      let key: CryptoKey;
      try {
        const whole = completeKey(pkcs8, certificate);
        key = await subtle.importKey('pkcs8', whole, scheme.parameters, false, ['sign']);
      } catch {
        continue; // a key of another kind
      }
      if (await checkedValue(certificate, scheme, probe, await sign(key)(probe))) {
        return signerOf(chainOf(certificate, certificates), sign(key));
      }
    }
  }
  const other = certificates.find(
    (certificate) => !certificate.isCa && keyOf(certificate) === undefined,
  );
  if (other) schemeFor(other);
  throw invalid(
    'signer.p12 has no certificate for its private key, or an RSA key under 2048 bits, which is too weak.',
  );
}

export async function readSigner(signer: AddSignatureOptions['signer']): Promise<Signer> {
  // JavaScript callers may pass anything.
  const given = signer as unknown;
  if (typeof given !== 'object' || given === null) {
    throw invalid('give a signer: { p12, password } or { certificates, sign }.');
  }
  if ('p12' in signer) {
    checkOptions('addSignature(), signer', signer, ['p12', 'password']);
    if (typeof signer.password !== 'string') throw invalid('signer.password must be a string.');
    return fromFile(signer.p12, signer.password);
  }
  checkOptions('addSignature(), signer', signer, ['certificates', 'sign']);
  if (!Array.isArray(signer.certificates) || typeof signer.sign !== 'function') {
    throw invalid('give a signer: { p12, password } or { certificates, sign }.');
  }
  const certificates = await readCertificateFiles(
    signer.certificates as readonly BinaryInput[],
    'signer.certificates',
  );
  return signerOf(certificates, async (data, scheme) => {
    let value: unknown;
    try {
      value = await signer.sign(data.slice(), scheme.name);
    } catch (cause) {
      throw new PdfBastionError('SIGNER_FAILED', 'addSignature(): signer.sign() failed.', {
        cause,
      });
    }
    if (value instanceof ArrayBuffer) return new Uint8Array(value);
    if (value instanceof Uint8Array) return value;
    throw new PdfBastionError(
      'SIGNER_FAILED',
      'addSignature(): signer.sign() must give the bytes of the signature.',
    );
  });
}
