/**
 * Timestamps (RFC 3161): an authority signs a hash with the date. The token goes with the signature
 * of a PDF, to prove that it existed at that date.
 */
import { PdfBastionError } from '@pdfbastion/core';

import { type Certificate, HASHES, verifySignature } from './certificate.ts';
import { parseSignedData, UnsupportedCms } from './cms.ts';
import {
  children,
  DerError,
  encodeDer,
  encodeInteger,
  encodeOid,
  expectTag,
  octets,
  oidOf,
  readDer,
  sameBytes,
  smallInteger,
  TAG,
  timeOf,
} from './der.ts';
import type { TimestampFunction } from './options.ts';

/** The attribute of a signature that holds a token. */
export const TIMESTAMP_TOKEN = '1.2.840.113549.1.9.16.2.14';
const TIMESTAMP_INFO = '1.2.840.113549.1.9.16.1.4';
const TIMESTAMPING = '1.3.6.1.5.5.7.3.8';
const SHA256 = '2.16.840.1.101.3.4.2.1';

const digest = async (hash: string, data: Uint8Array): Promise<Uint8Array<ArrayBuffer>> =>
  new Uint8Array(await globalThis.crypto.subtle.digest(hash, new Uint8Array(data)));

export interface Timestamp {
  readonly time: Date;
  readonly authority: Certificate | undefined;
  readonly certificates: readonly Certificate[];
  /**
   * Made by the key of `authority`, for this signature. `undefined`: an algorithm not handled, or
   * too weak.
   */
  readonly intact: boolean | undefined;
  readonly nonce: Uint8Array | undefined;
}

/** Whether a certificate is one of a timestamp authority: any other must not give dates. */
export const mayTimestamp = ({ purposes }: Certificate): boolean =>
  purposes?.includes(TIMESTAMPING) === true;

/** Read a token, and check it for `value`. Throws `DerError` or `UnsupportedCms`. */
export async function readTimestamp(token: Uint8Array, value: Uint8Array): Promise<Timestamp> {
  const data = parseSignedData(token, TIMESTAMP_INFO);
  const { signer, attributes, content } = data;
  // The attributes are required: without them, another signature could be taken for a token.
  if (!content || !attributes) throw new DerError('Not a timestamp.');
  // version, policy, messageImprint, serialNumber, genTime, accuracy?, ordering?, nonce?, …
  const [, , imprint, , time, ...rest] = children(expectTag(readDer(content), TAG.sequence));
  const [algorithm, hashed] = children(expectTag(imprint, TAG.sequence));
  const hash = HASHES[oidOf(children(expectTag(algorithm, TAG.sequence))[0])];

  const isIntact = async (): Promise<boolean | undefined> => {
    if (!hash || !data.digest) return undefined;
    if (!signer) return false;
    if (!sameBytes(await digest(hash, value), octets(hashed))) return false;
    if (!sameBytes(await digest(data.digest, content), attributes.messageDigest)) return false;
    const named = attributes.certificateHash;
    if (named?.hash && !sameBytes(await digest(named.hash, signer.bytes), named.value))
      return false;
    const { algorithm: scheme, signature } = data;
    return verifySignature(signer, scheme, signature, attributes.bytes, data.digest);
  };
  return {
    time: timeOf(time),
    authority: signer,
    certificates: data.certificates,
    intact: await isIntact(),
    nonce: rest.find(({ tag }) => tag === TAG.integer)?.content,
  };
}

/** The token among the attributes added to a signature. Throws `DerError`. */
export function findToken(attributes: ReturnType<typeof readDer>): Uint8Array | undefined {
  for (const attribute of children(attributes)) {
    const [type, values] = children(expectTag(attribute, TAG.sequence));
    if (oidOf(type) === TIMESTAMP_TOKEN) return children(expectTag(values, TAG.set))[0]?.bytes;
  }
  return undefined;
}

const failed = (message: string, cause?: unknown): PdfBastionError =>
  new PdfBastionError('TIMESTAMP_FAILED', `addSignature(): ${message}`, { cause });

/** The token inside the answer of an authority. */
function tokenOf(answer: Uint8Array): Uint8Array {
  const [information, token] = children(expectTag(readDer(answer), TAG.sequence));
  const status = smallInteger(children(expectTag(information, TAG.sequence))[0]);
  // 0: granted. 1: granted, with changes, which are checked as the rest.
  if (status > 1 || !token) {
    throw failed(`the timestamp authority refused the request (status ${status}).`);
  }
  return token.bytes;
}

/** Ask for a timestamp of `value`, and check the answer before it goes in the file. */
export async function requestTimestamp(
  ask: TimestampFunction,
  value: Uint8Array,
): Promise<Uint8Array> {
  // Random, so that an old answer cannot be given again.
  const nonce = encodeInteger(globalThis.crypto.getRandomValues(new Uint8Array(8)));
  const request = encodeDer(
    TAG.sequence,
    encodeInteger(Uint8Array.of(1)),
    encodeDer(
      TAG.sequence,
      encodeDer(TAG.sequence, encodeOid(SHA256), encodeDer(0x05)),
      encodeDer(TAG.octetString, await digest('SHA-256', value)),
    ),
    nonce,
    encodeDer(TAG.boolean, Uint8Array.of(0xff)), // with the certificates
  );
  let answer: unknown;
  try {
    answer = await ask(request);
  } catch (cause) {
    throw failed('timestamp() failed.', cause);
  }
  const bytes = answer instanceof ArrayBuffer ? new Uint8Array(answer) : answer;
  if (!(bytes instanceof Uint8Array)) {
    throw failed('timestamp() must give the bytes of the answer.');
  }
  try {
    const token = tokenOf(bytes);
    const { authority, intact, nonce: given } = await readTimestamp(token, value);
    if (intact === undefined) {
      throw failed('the timestamp uses an algorithm that is not supported, or too weak (SHA-1).');
    }
    if (!intact || !given || !sameBytes(given, readDer(nonce).content)) {
      throw failed('the timestamp is not one of this signature.');
    }
    if (!authority || !mayTimestamp(authority)) {
      throw failed('the certificate of the timestamp is not one of a timestamp authority.');
    }
    return token;
  } catch (cause) {
    if (!(cause instanceof DerError || cause instanceof UnsupportedCms)) throw cause;
    throw failed('timestamp() did not give the answer of a timestamp authority.', cause);
  }
}
