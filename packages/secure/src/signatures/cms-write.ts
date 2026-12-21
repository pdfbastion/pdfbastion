/**
 * Writes the CMS `SignedData` structure (RFC 5652) of a PDF signature, with the attributes CAdES
 * asks for.
 */
import { HASHES } from './certificate.ts';
import { concat, encodeDer, encodeInteger, encodeOid, TAG } from './der.ts';
import type { Signer } from './signer.ts';
import { TIMESTAMP_TOKEN } from './timestamp.ts';

const SIGNED_DATA = encodeOid('1.2.840.113549.1.7.2');
const DATA = encodeOid('1.2.840.113549.1.7.1');
const CONTENT_TYPE = encodeOid('1.2.840.113549.1.9.3');
const MESSAGE_DIGEST = encodeOid('1.2.840.113549.1.9.4');
const SIGNING_CERTIFICATE_V2 = encodeOid('1.2.840.113549.1.9.16.2.47');

const VERSION = encodeInteger(Uint8Array.of(1));

const sequence = (...content: readonly Uint8Array[]): Uint8Array<ArrayBuffer> =>
  encodeDer(TAG.sequence, ...content);

/** DER wants the elements of a set in the order of their bytes. */
function compare(a: Uint8Array, b: Uint8Array): number {
  const at = a.findIndex((byte, i) => byte !== b[i]);
  return at < 0 ? a.length - b.length : (a[at] ?? 0) - (b[at] ?? 0);
}

const attribute = (type: Uint8Array, value: Uint8Array): Uint8Array =>
  sequence(type, encodeDer(TAG.set, value));

/**
 * The signature of `covered`, the bytes of the file outside the room for the signature.
 * `timestamp` gives the token of an authority for the value of the signature.
 */
export async function writeSignedData(
  covered: Uint8Array<ArrayBuffer>,
  signer: Signer,
  timestamp?: (value: Uint8Array) => Promise<Uint8Array>,
): Promise<Uint8Array<ArrayBuffer>> {
  const { certificate, certificates, hash } = signer;
  const digest = async (data: Uint8Array): Promise<Uint8Array> =>
    new Uint8Array(await globalThis.crypto.subtle.digest(hash, new Uint8Array(data)));
  const oid = Object.keys(HASHES).find((key) => HASHES[key] === hash) ?? '';
  const algorithm = sequence(encodeOid(oid));

  // Names the certificate, so that another one with the same key cannot take its place. SHA-256 is
  // the default and is left out, as DER asks.
  const reference = sequence(
    ...(hash === 'SHA-256' ? [] : [algorithm]),
    encodeDer(TAG.octetString, await digest(certificate.bytes)),
  );
  const attributes = [
    attribute(CONTENT_TYPE, DATA),
    attribute(MESSAGE_DIGEST, encodeDer(TAG.octetString, await digest(covered))),
    attribute(SIGNING_CERTIFICATE_V2, sequence(sequence(reference))),
  ].sort(compare);
  // Signed as a SET, stored under the tag `[0]` (RFC 5652 §5.4).
  const signed = encodeDer(TAG.set, ...attributes);
  const value = await signer.sign(signed);
  const token = await timestamp?.(value);
  const stored = concat([Uint8Array.of(0xa0), signed.subarray(1)]);

  const information = sequence(
    VERSION,
    sequence(certificate.issuer, encodeDer(TAG.integer, certificate.serial)),
    algorithm,
    stored,
    signer.identifier,
    encodeDer(TAG.octetString, value),
    // Under the tag `[1]`: added after the signature, which does not cover it.
    ...(token ? [encodeDer(0xa1, attribute(encodeOid(TIMESTAMP_TOKEN), token))] : []),
  );
  return sequence(
    SIGNED_DATA,
    encodeDer(
      0xa0,
      sequence(
        VERSION,
        encodeDer(TAG.set, algorithm),
        sequence(DATA),
        encodeDer(0xa0, ...certificates.map(({ bytes }) => bytes)),
        encodeDer(TAG.set, information),
      ),
    ),
  );
}
