/**
 * The CMS `SignedData` structure (RFC 5652) held by a PDF signature.
 */
import { type Certificate, HASHES, type Hash, parseCertificate } from './certificate.ts';
import {
  children,
  concat,
  DerError,
  type DerNode,
  expectTag,
  octets,
  oidOf,
  readDer,
  sameBytes,
  TAG,
  timeOf,
} from './der.ts';

const SIGNED_DATA = '1.2.840.113549.1.7.2';
export const DATA = '1.2.840.113549.1.7.1';
const CONTENT_TYPE = '1.2.840.113549.1.9.3';
const MESSAGE_DIGEST = '1.2.840.113549.1.9.4';
const SIGNING_TIME = '1.2.840.113549.1.9.5';
const SIGNING_CERTIFICATE_V2 = '1.2.840.113549.1.9.16.2.47';

/** The signature is well formed but of a kind that is not handled. */
export class UnsupportedCms extends Error {
  override readonly name = 'UnsupportedCms';
}

export interface SignedData {
  readonly certificates: readonly Certificate[];
  readonly signer: Certificate | undefined;
  /** Hash of the document; `undefined` when not supported. */
  readonly digest: Hash | undefined;
  readonly algorithm: DerNode;
  readonly signature: Uint8Array;
  /** `undefined`: the document itself is signed. */
  readonly attributes: SignedAttributes | undefined;
  /** What is signed, when the structure holds it. */
  readonly content: Uint8Array | undefined;
  /** Added after the signature, which does not cover them. Not read yet: they may be damaged. */
  readonly unsigned: DerNode | undefined;
}

export interface SignedAttributes {
  /** What the signature covers. */
  readonly bytes: Uint8Array;
  readonly messageDigest: Uint8Array;
  readonly signingTime: Date | undefined;
  /** Hash of the signer's certificate (CAdES). */
  readonly certificateHash:
    { readonly hash: Hash | undefined; readonly value: Uint8Array } | undefined;
}

function readAttributes(node: DerNode, contentType: string): SignedAttributes {
  const values = new Map<string, DerNode>();
  for (const attribute of children(node)) {
    const [type, set] = children(expectTag(attribute, TAG.sequence));
    const oid = oidOf(type);
    const [value, ...others] = children(expectTag(set, TAG.set));
    if (![CONTENT_TYPE, MESSAGE_DIGEST, SIGNING_TIME, SIGNING_CERTIFICATE_V2].includes(oid)) {
      continue;
    }
    // One value, given once: anything else could be read in two ways.
    if (!value || others.length > 0 || values.has(oid)) throw new DerError('Ambiguous attribute.');
    values.set(oid, value);
  }
  if (oidOf(values.get(CONTENT_TYPE)) !== contentType)
    throw new DerError('Unexpected content type.');
  const time = values.get(SIGNING_TIME);

  let certificateHash: SignedAttributes['certificateHash'];
  const reference = values.get(SIGNING_CERTIFICATE_V2);
  if (reference) {
    // SigningCertificateV2 { certs SEQUENCE OF { hashAlgorithm DEFAULT sha256, certHash, … } }
    const first = children(expectTag(children(reference)[0], TAG.sequence))[0];
    const parts = children(expectTag(first, TAG.sequence));
    const named = parts[0]?.tag === TAG.sequence ? parts.shift() : undefined;
    certificateHash = {
      hash: named ? HASHES[oidOf(children(named)[0])] : 'SHA-256',
      value: octets(parts[0]),
    };
  }
  return {
    // Signed as a SET OF, not with the `[0]` tag it is stored under (RFC 5652 §5.4).
    bytes: concat([Uint8Array.of(TAG.set), node.bytes.subarray(1)]),
    messageDigest: octets(values.get(MESSAGE_DIGEST)),
    signingTime: time && timeOf(time),
    certificateHash,
  };
}

/** Read a signature of this kind of content. Throws `DerError` or `UnsupportedCms`. */
export function parseSignedData(bytes: Uint8Array, contentType: string): SignedData {
  const [type, wrapped] = children(expectTag(readDer(bytes), TAG.sequence));
  if (oidOf(type) !== SIGNED_DATA) throw new UnsupportedCms('Not signed data.');
  const parts = children(expectTag(children(expectTag(wrapped, 0xa0))[0], TAG.sequence));
  // version, digestAlgorithms, encapContentInfo, [0] certificates?, [1] crls?, signerInfos
  const content = children(expectTag(parts[2], TAG.sequence));
  if (oidOf(content[0]) !== contentType) throw new UnsupportedCms('Signs something else.');

  const certificates: Certificate[] = [];
  for (const node of children(parts.find(({ tag }) => tag === 0xa0) ?? emptySet())) {
    if (node.tag !== TAG.sequence) continue; // other certificate formats
    try {
      certificates.push(parseCertificate(node.bytes));
    } catch (error) {
      // An unreadable certificate is not used; the signer's is then reported missing.
      if (!(error instanceof DerError)) throw error;
    }
  }

  const signers = children(expectTag(parts.at(-1), TAG.set));
  if (signers.length !== 1) throw new UnsupportedCms('Expected one signer.');
  const fields = children(expectTag(signers[0], TAG.sequence));
  const [, identifier, digestAlgorithm, ...rest] = fields;
  const attributesNode = rest[0]?.tag === 0xa0 ? rest.shift() : undefined;
  const [algorithm, signature, unsigned] = rest;
  if (!identifier) throw new DerError('Unexpected end.');

  let signer: Certificate | undefined;
  if (identifier.tag === 0x80) {
    signer = certificates.find(
      ({ keyIdentifier }) => keyIdentifier && sameBytes(keyIdentifier, identifier.content),
    );
  } else {
    const [issuer, serial] = children(expectTag(identifier, TAG.sequence));
    if (!issuer || !serial) throw new DerError('Unexpected end.');
    signer = certificates.find(
      (candidate) =>
        sameBytes(candidate.issuer, issuer.bytes) && sameBytes(candidate.serial, serial.content),
    );
  }
  return {
    certificates,
    signer,
    digest: HASHES[oidOf(children(expectTag(digestAlgorithm, TAG.sequence))[0])],
    algorithm: expectTag(algorithm, TAG.sequence),
    signature: octets(signature),
    attributes: attributesNode && readAttributes(attributesNode, contentType),
    content: content[1] && octets(children(expectTag(content[1], 0xa0))[0]),
    unsigned: unsigned?.tag === 0xa1 ? unsigned : undefined,
  };
}

function emptySet(): DerNode {
  return { tag: TAG.set, bytes: new Uint8Array(0), content: new Uint8Array(0) };
}
