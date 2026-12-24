/**
 * X.509 certificates (RFC 5280): reading them, checking signatures with their keys through
 * WebCrypto, and following a chain up to a certificate the caller trusts.
 */
import {
  bitStringBytes,
  children,
  DerError,
  type DerNode,
  encodeDer,
  expectTag,
  octets,
  oidOf,
  readDer,
  sameBytes,
  smallInteger,
  TAG,
  timeOf,
} from './der.ts';

export type Hash = 'SHA-256' | 'SHA-384' | 'SHA-512';

/** Digest algorithms accepted. SHA-1 and MD5 are broken: forged documents can match them. */
export const HASHES: Readonly<Record<string, Hash>> = {
  '2.16.840.1.101.3.4.2.1': 'SHA-256',
  '2.16.840.1.101.3.4.2.2': 'SHA-384',
  '2.16.840.1.101.3.4.2.3': 'SHA-512',
};

const RSA = '1.2.840.113549.1.1.1';
const RSA_PSS = '1.2.840.113549.1.1.10';
const MGF1 = '1.2.840.113549.1.1.8';
const EC = '1.2.840.10045.2.1';

const RSA_WITH: Readonly<Record<string, Hash>> = {
  '1.2.840.113549.1.1.11': 'SHA-256',
  '1.2.840.113549.1.1.12': 'SHA-384',
  '1.2.840.113549.1.1.13': 'SHA-512',
};
const ECDSA_WITH: Readonly<Record<string, Hash>> = {
  '1.2.840.10045.4.3.2': 'SHA-256',
  '1.2.840.10045.4.3.3': 'SHA-384',
  '1.2.840.10045.4.3.4': 'SHA-512',
};
const CURVES: Readonly<Record<string, { readonly name: string; readonly size: number }>> = {
  '1.2.840.10045.3.1.7': { name: 'P-256', size: 32 },
  '1.3.132.0.34': { name: 'P-384', size: 48 },
  '1.3.132.0.35': { name: 'P-521', size: 66 },
};

const MIN_RSA_BITS = 2048;

/** Extensions whose meaning is applied here, or does not restrict the chain. */
const KNOWN_EXTENSIONS = new Set([
  '2.5.29.14', // subject key identifier
  '2.5.29.15', // key usage
  '2.5.29.17', // subject alternative name
  '2.5.29.19', // basic constraints
  '2.5.29.32', // certificate policies
  '2.5.29.35', // authority key identifier
  '2.5.29.37', // extended key usage
]);

// Bits of KeyUsage (first byte).
const DIGITAL_SIGNATURE = 0x80;
const NON_REPUDIATION = 0x40;
const KEY_CERT_SIGN = 0x04;

export interface Certificate {
  readonly bytes: Uint8Array;
  readonly serial: Uint8Array;
  /** Names as encoded: compared byte by byte. */
  readonly issuer: Uint8Array;
  readonly subject: Uint8Array;
  readonly issuerName: string;
  readonly subjectName: string;
  readonly validFrom: Date;
  readonly validTo: Date;
  readonly publicKey: DerNode;
  readonly keyIdentifier: Uint8Array | undefined;
  readonly keyUsage: number | undefined;
  /** What the key is for, when the certificate says it. */
  readonly purposes: readonly string[] | undefined;
  readonly isCa: boolean;
  /** How many CA certificates may follow it in a chain. */
  readonly pathLength: number | undefined;
  /** Has a critical extension this code does not apply: the certificate cannot be trusted. */
  readonly unknownCritical: boolean;
  readonly signedPart: Uint8Array;
  readonly signatureAlgorithm: DerNode;
  readonly signature: Uint8Array;
}

// ─── names ─────────────────────────────────────────────────────────────────────────────────

const ATTRIBUTES: Readonly<Record<string, string>> = {
  '2.5.4.3': 'CN',
  '2.5.4.4': 'SN',
  '2.5.4.5': 'serialNumber',
  '2.5.4.6': 'C',
  '2.5.4.7': 'L',
  '2.5.4.8': 'ST',
  '2.5.4.9': 'street',
  '2.5.4.10': 'O',
  '2.5.4.11': 'OU',
  '2.5.4.12': 'title',
  '2.5.4.42': 'GN',
  '2.5.4.97': 'organizationIdentifier',
  '0.9.2342.19200300.100.1.25': 'DC',
  '1.2.840.113549.1.9.1': 'emailAddress',
};

function stringOf({ tag, content }: DerNode): string {
  switch (tag) {
    case 0x0c: // UTF8String
      return new TextDecoder().decode(content);
    case 0x1e: // BMPString
      return new TextDecoder('utf-16be').decode(content);
    case 0x1c: {
      // UniversalString
      let out = '';
      for (let i = 0; i + 3 < content.length; i += 4) {
        const code =
          (content[i + 1] ?? 0) * 65536 + (content[i + 2] ?? 0) * 256 + (content[i + 3] ?? 0);
        out += code <= 0x10ffff ? String.fromCodePoint(code) : '�';
      }
      return out;
    }
    default:
      return new TextDecoder('latin1').decode(content);
  }
}

/** `CN=Ann Smith, O=Acme, C=FR`: most specific part first (RFC 4514). */
function nameText(name: DerNode): string {
  return children(expectTag(name, TAG.sequence))
    .reverse()
    .map((set) =>
      children(expectTag(set, TAG.set))
        .map((pair) => {
          const [type, value] = children(expectTag(pair, TAG.sequence));
          const oid = oidOf(type);
          const text = value ? stringOf(value) : '';
          return `${ATTRIBUTES[oid] ?? oid}=${text.replace(/[\\",+<>;]/g, '\\$&')}`;
        })
        .join('+'),
    )
    .join(', ');
}

// ─── certificates ──────────────────────────────────────────────────────────────────────────

/** Read a certificate. Throws `DerError`. */
export function parseCertificate(bytes: Uint8Array): Certificate {
  const root = expectTag(readDer(bytes), TAG.sequence);
  const [signedPart, outerAlgorithm, signature] = children(root);
  const fields = children(expectTag(signedPart, TAG.sequence));
  if (fields[0]?.tag === 0xa0) fields.shift(); // version
  const [serial, innerAlgorithm, issuer, validity, subject, publicKey, ...rest] = fields;
  const signatureAlgorithm = expectTag(outerAlgorithm, TAG.sequence);
  if (!signedPart || !issuer || !subject || !innerAlgorithm) throw new DerError('Unexpected end.');
  // The signed copy of the algorithm must match the unsigned one (RFC 5280 §4.1.1.2).
  if (!sameBytes(innerAlgorithm.bytes, signatureAlgorithm.bytes)) {
    throw new DerError('The two signature algorithms differ.');
  }
  const [from, to] = children(expectTag(validity, TAG.sequence));

  let keyIdentifier: Uint8Array | undefined;
  let keyUsage: number | undefined;
  let purposes: string[] | undefined;
  let isCa = false;
  let pathLength: number | undefined;
  let unknownCritical = false;
  const extensions = rest.find((node) => node.tag === 0xa3);
  const list = extensions ? children(expectTag(children(extensions)[0], TAG.sequence)) : [];
  for (const extension of list) {
    const parts = children(expectTag(extension, TAG.sequence));
    const oid = oidOf(parts[0]);
    const critical = parts[1]?.tag === TAG.boolean && parts[1].content[0] !== 0;
    if (!KNOWN_EXTENSIONS.has(oid)) {
      if (critical) unknownCritical = true;
      continue;
    }
    const value = readDer(octets(parts.at(-1)));
    if (oid === '2.5.29.14') keyIdentifier = octets(value);
    if (oid === '2.5.29.15') keyUsage = expectTag(value, TAG.bitString).content[1] ?? 0;
    if (oid === '2.5.29.37') purposes = children(expectTag(value, TAG.sequence)).map(oidOf);
    if (oid === '2.5.29.19') {
      const constraints = children(expectTag(value, TAG.sequence));
      isCa = constraints[0]?.tag === TAG.boolean && constraints[0].content[0] !== 0;
      const limit = constraints.find((node) => node.tag === TAG.integer);
      if (limit) pathLength = smallInteger(limit);
    }
  }

  return {
    bytes: root.bytes,
    serial: expectTag(serial, TAG.integer).content,
    issuer: issuer.bytes,
    subject: subject.bytes,
    issuerName: nameText(issuer),
    subjectName: nameText(subject),
    validFrom: timeOf(from),
    validTo: timeOf(to),
    publicKey: expectTag(publicKey, TAG.sequence),
    keyIdentifier,
    keyUsage,
    purposes,
    isCa,
    pathLength,
    unknownCritical,
    signedPart: signedPart.bytes,
    signatureAlgorithm,
    signature: bitStringBytes(signature),
  };
}

const PEM = /-----BEGIN (?:X509 |TRUSTED )?CERTIFICATE-----([\s\S]+?)-----END/g;

/** The certificates of a DER or PEM file (PEM may hold several). Throws `DerError`. */
export function readCertificates(file: Uint8Array): Certificate[] {
  if (file[0] === TAG.sequence) return [parseCertificate(file)];
  const blocks = [...new TextDecoder('latin1').decode(file).matchAll(PEM)];
  if (blocks.length === 0) throw new DerError('No certificate found.');
  return blocks.map(([, base64 = '']) => {
    let binary: string;
    try {
      binary = atob(base64.replace(/\s/g, ''));
    } catch {
      throw new DerError('Invalid base64.');
    }
    return parseCertificate(Uint8Array.from(binary, (char) => char.charCodeAt(0)));
  });
}

// ─── signatures ────────────────────────────────────────────────────────────────────────────

interface Scheme {
  readonly kind: 'rsa' | 'pss' | 'ecdsa';
  readonly hash: Hash;
  readonly saltLength?: number;
}

function pssScheme(parameters: DerNode | undefined): Scheme | undefined {
  // Without parameters the hash is SHA-1 (RFC 4055), which is refused.
  if (parameters?.tag !== TAG.sequence) return undefined;
  const parts = children(parameters);
  const part = (tag: number): DerNode | undefined => {
    const holder = parts.find((node) => node.tag === tag);
    return holder && children(holder)[0];
  };
  const digest = part(0xa0);
  const mask = part(0xa1);
  const salt = part(0xa2);
  const hash = digest && HASHES[oidOf(children(digest)[0])];
  const [maskOid, maskDigest] = mask ? children(mask) : [];
  if (!hash || !maskDigest || oidOf(maskOid) !== MGF1) return undefined;
  // WebCrypto uses one hash for both.
  if (HASHES[oidOf(children(maskDigest)[0])] !== hash) return undefined;
  return { kind: 'pss', hash, saltLength: salt ? smallInteger(salt) : 20 };
}

function schemeOf(algorithm: DerNode, digest: Hash | undefined): Scheme | undefined {
  const [type, parameters] = children(algorithm);
  const oid = oidOf(type);
  if (oid === RSA) return digest && { kind: 'rsa', hash: digest };
  if (oid === RSA_PSS) return pssScheme(parameters);
  const rsa = RSA_WITH[oid];
  if (rsa) return { kind: 'rsa', hash: rsa };
  const ecdsa = ECDSA_WITH[oid];
  return ecdsa && { kind: 'ecdsa', hash: ecdsa };
}

/** An ECDSA signature from `SEQUENCE { r, s }` to the fixed-size form WebCrypto takes. */
function rawEcdsa(signature: Uint8Array, size: number): Uint8Array<ArrayBuffer> | undefined {
  const out = new Uint8Array(size * 2);
  const numbers = children(expectTag(readDer(signature), TAG.sequence));
  if (numbers.length !== 2) return undefined;
  for (const [i, number] of numbers.entries()) {
    let { content } = expectTag(number, TAG.integer);
    while (content.length > 1 && content[0] === 0) content = content.subarray(1);
    if (content.length > size) return undefined;
    out.set(content, size * (i + 1) - content.length);
  }
  return out;
}

/**
 * Whether `signature` over `data` was made with the key of `certificate`. `undefined` when the
 * algorithm or the key is not supported. `digest` is the hash to use when the algorithm does not
 * name one.
 */
export async function verifySignature(
  certificate: Certificate,
  algorithm: DerNode,
  signature: Uint8Array,
  data: Uint8Array,
  digest?: Hash,
): Promise<boolean | undefined> {
  const scheme = schemeOf(algorithm, digest);
  const [keyAlgorithm, keyBits] = children(certificate.publicKey);
  if (!scheme || !keyAlgorithm || !keyBits) return undefined;
  const [keyType, keyParameters] = children(keyAlgorithm);
  const keyOid = oidOf(keyType);
  const { subtle } = globalThis.crypto;
  const signed = new Uint8Array(data);

  if (scheme.kind === 'ecdsa') {
    const curve = keyOid === EC ? CURVES[oidOf(keyParameters)] : undefined;
    if (!curve) return undefined;
    const raw = rawEcdsa(signature, curve.size);
    if (!raw) return false;
    let key: CryptoKey;
    try {
      key = await subtle.importKey(
        'spki',
        new Uint8Array(certificate.publicKey.bytes),
        { name: 'ECDSA', namedCurve: curve.name },
        false,
        ['verify'],
      );
    } catch {
      return undefined;
    }
    return subtle.verify({ name: 'ECDSA', hash: scheme.hash }, key, raw, signed);
  }

  // A key marked for PSS only must not check the older scheme.
  if (keyOid !== RSA && !(keyOid === RSA_PSS && scheme.kind === 'pss')) return undefined;
  const name = scheme.kind === 'pss' ? 'RSA-PSS' : 'RSASSA-PKCS1-v1_5';
  // WebCrypto only takes keys labelled as plain RSA.
  const rsaLabel = encodeDer(
    TAG.sequence,
    encodeDer(TAG.oid, Uint8Array.of(0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01)),
    encodeDer(0x05),
  );
  let key: CryptoKey;
  try {
    key = await subtle.importKey(
      'spki',
      encodeDer(TAG.sequence, rsaLabel, keyBits.bytes),
      { name, hash: scheme.hash },
      false,
      ['verify'],
    );
  } catch {
    return undefined;
  }
  // Shorter keys can be broken: what they sign proves nothing.
  if ((key.algorithm as RsaKeyAlgorithm).modulusLength < MIN_RSA_BITS) return undefined;
  return subtle.verify(
    scheme.kind === 'pss' ? { name, saltLength: scheme.saltLength ?? 20 } : { name },
    key,
    new Uint8Array(signature),
    signed,
  );
}

/**
 * The kind of key of a certificate: `RSA`, or the name of a curve. `undefined` when the key is not
 * supported for signing.
 */
export function keyOf(certificate: Certificate): string | undefined {
  const [algorithm] = children(certificate.publicKey);
  if (!algorithm) return undefined;
  const [type, parameters] = children(algorithm);
  const oid = oidOf(type);
  if (oid === RSA) return 'RSA';
  return oid === EC && parameters?.tag === TAG.oid ? CURVES[oidOf(parameters)]?.name : undefined;
}

/**
 * An ECDSA private key (PKCS #8) with its public key, taken from the certificate when it is left
 * out: Java writes such keys, and Firefox refuses them. Other keys are given back as they are.
 */
export function completeKey(
  pkcs8: Uint8Array<ArrayBuffer>,
  certificate: Certificate,
): Uint8Array<ArrayBuffer> {
  const [version, algorithm, key] = children(expectTag(readDer(pkcs8), TAG.sequence));
  if (!version || !algorithm || oidOf(children(algorithm)[0]) !== EC) return pkcs8;
  const parts = children(expectTag(readDer(octets(key)), TAG.sequence));
  const [, publicBits] = children(certificate.publicKey);
  if (!publicBits || parts.some(({ tag }) => tag === 0xa1)) return pkcs8;
  return encodeDer(
    TAG.sequence,
    version.bytes,
    algorithm.bytes,
    encodeDer(
      TAG.octetString,
      encodeDer(
        TAG.sequence,
        ...parts.map(({ bytes }) => bytes),
        encodeDer(0xa1, publicBits.bytes),
      ),
    ),
  );
}

// ─── chains ────────────────────────────────────────────────────────────────────────────────

export function validAt(certificate: Certificate, date: Date): boolean {
  return certificate.validFrom <= date && date <= certificate.validTo;
}

/** Whether the certificate is for signing documents, as far as it says. */
export function maySign({ keyUsage }: Certificate): boolean {
  return keyUsage === undefined || (keyUsage & (DIGITAL_SIGNATURE | NON_REPUDIATION)) !== 0;
}

const MAX_CHAIN = 8;
/** Signature checks per chain search: a file full of look-alike certificates must not hang. */
const MAX_CHECKS = 64;

/**
 * Whether a chain of valid certificates links `leaf` to one of `anchors`, every one of them valid
 * at `date`. `others` are the certificates found in the document.
 */
export async function isTrusted(
  leaf: Certificate,
  others: readonly Certificate[],
  anchors: readonly Certificate[],
  date: Date,
): Promise<boolean> {
  if (!maySign(leaf)) return false;
  const isAnchor = (certificate: Certificate): boolean =>
    anchors.some((anchor) => sameBytes(anchor.bytes, certificate.bytes));
  let checks = 0;

  const reaches = async (
    certificate: Certificate,
    below: readonly Certificate[],
  ): Promise<boolean> => {
    if (certificate.unknownCritical || !validAt(certificate, date)) return false;
    if (isAnchor(certificate)) return true;
    if (below.length >= MAX_CHAIN) return false;
    const chain = [...below, certificate];
    for (const issuer of [...anchors, ...others]) {
      if (!sameBytes(issuer.subject, certificate.issuer)) continue;
      if (chain.some((known) => sameBytes(known.bytes, issuer.bytes))) continue;
      // Only an authority may issue certificates: otherwise any certificate could make others.
      if (!issuer.isCa) continue;
      if (issuer.keyUsage !== undefined && (issuer.keyUsage & KEY_CERT_SIGN) === 0) continue;
      if (issuer.pathLength !== undefined && below.length > issuer.pathLength) continue;
      if ((checks += 1) > MAX_CHECKS) return false;
      const { signatureAlgorithm, signature, signedPart } = certificate;
      let signed: boolean | undefined;
      try {
        signed = await verifySignature(issuer, signatureAlgorithm, signature, signedPart);
      } catch (error) {
        if (!(error instanceof DerError)) throw error;
      }
      if (signed === true && (await reaches(issuer, chain))) return true;
    }
    return false;
  };
  return reaches(leaf, []);
}
