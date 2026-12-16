/**
 * Reads the private key and the certificates of a `.p12` (or `.pfx`) file: PKCS #12 (RFC 7292),
 * protected by a password.
 */
import { PdfBastionError } from '@pdfbastion/core';

import { type Certificate, parseCertificate } from './certificate.ts';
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
  smallInteger,
  TAG,
} from './der.ts';
import { decryptRc2, decryptTripleDes } from './old-ciphers.ts';

const DATA = '1.2.840.113549.1.7.1';
const ENCRYPTED_DATA = '1.2.840.113549.1.7.6';
const BAG = '1.2.840.113549.1.12.10.1.';
const KEY_BAG = `${BAG}1`;
const SHROUDED_KEY_BAG = `${BAG}2`;
const CERTIFICATE_BAG = `${BAG}3`;
const NESTED_BAG = `${BAG}6`;
const X509_CERTIFICATE = '1.2.840.113549.1.9.22.1';

const PBES2 = '1.2.840.113549.1.5.13';
const PBKDF2 = '1.2.840.113549.1.5.12';

interface Digest {
  readonly name: string;
  /** Bytes of a result, and of a block. */
  readonly size: number;
  readonly block: number;
}
const SHA1: Digest = { name: 'SHA-1', size: 20, block: 64 };
const DIGESTS: Readonly<Record<string, Digest>> = {
  '1.3.14.3.2.26': SHA1,
  '2.16.840.1.101.3.4.2.1': { name: 'SHA-256', size: 32, block: 64 },
  '2.16.840.1.101.3.4.2.2': { name: 'SHA-384', size: 48, block: 128 },
  '2.16.840.1.101.3.4.2.3': { name: 'SHA-512', size: 64, block: 128 },
};
/** HMAC functions of PBKDF2. Not given: SHA-1. */
const HMACS: Readonly<Record<string, string>> = {
  '1.2.840.113549.2.7': 'SHA-1',
  '1.2.840.113549.2.9': 'SHA-256',
  '1.2.840.113549.2.10': 'SHA-384',
  '1.2.840.113549.2.11': 'SHA-512',
};
const AES: Readonly<Record<string, number>> = {
  '2.16.840.1.101.3.4.1.2': 128,
  '2.16.840.1.101.3.4.1.22': 192,
  '2.16.840.1.101.3.4.1.42': 256,
};
const TRIPLE_DES = '1.2.840.113549.3.7';

type Decipher = typeof decryptRc2;
/** Ciphers of the first version of the format, with the size of their key. */
const OLD_CIPHERS: Readonly<Record<string, { readonly size: number; readonly run: Decipher }>> = {
  '1.2.840.113549.1.12.1.3': { size: 24, run: decryptTripleDes },
  '1.2.840.113549.1.12.1.4': { size: 16, run: decryptTripleDes },
  '1.2.840.113549.1.12.1.5': { size: 16, run: decryptRc2 },
  '1.2.840.113549.1.12.1.6': { size: 5, run: decryptRc2 },
};

/**
 * Most rounds of password hashing accepted: files use 1 000 to 600 000. A file asking for billions
 * would hang the page. The old way runs in JavaScript, much slower.
 */
const MAX_ROUNDS = 10_000_000;
const MAX_OLD_ROUNDS = 500_000;

type Secret = Uint8Array<ArrayBuffer>;

interface Password {
  readonly text: string;
  /** For the old ciphers and the check of the password. */
  readonly old: Secret;
}

function unsupported(what: string): PdfBastionError {
  return new PdfBastionError(
    'UNSUPPORTED_FEATURE',
    `signer.p12 uses ${what}, which is not supported: export it again with AES-256.`,
  );
}

function wrongPassword(): PdfBastionError {
  return new PdfBastionError('WRONG_PASSWORD', 'The password of signer.p12 is not the right one.');
}

const hash = async (name: string, data: Secret): Promise<Secret> =>
  new Uint8Array(await globalThis.crypto.subtle.digest(name, data));

function rounds(node: DerNode | undefined, max: number): number {
  const value = smallInteger(node);
  if (value < 1 || value > max) throw unsupported(`${value} rounds of password hashing`);
  return value;
}

/** Repeat bytes up to a whole number of blocks. */
function fill(bytes: Uint8Array, block: number): Secret {
  const size = Math.ceil(bytes.length / block) * block;
  return Uint8Array.from({ length: size }, (_, i) => bytes[i % bytes.length] ?? 0);
}

/** A key (1), an initialization vector (2) or a MAC key (3) from a password (RFC 7292 B.2). */
async function derive(
  use: 1 | 2 | 3,
  password: Secret,
  salt: Uint8Array,
  count: number,
  size: number,
  { name, block }: Digest = SHA1,
): Promise<Secret> {
  const material = concat([fill(salt, block), fill(password, block)]);
  const id = new Uint8Array(block).fill(use);
  let out: Secret = new Uint8Array(0);
  for (;;) {
    let round = await hash(name, concat([id, material]));
    for (let i = 1; i < count; i += 1) round = await hash(name, round);
    out = concat([out, round]);
    if (out.length >= size) return out.slice(0, size);
    // Add the result, plus one, to each block of the material, as large numbers.
    const added = fill(round, block);
    for (let start = 0; start < material.length; start += block) {
      let carry = 1;
      for (let i = block - 1; i >= 0; i -= 1) {
        carry += (material[start + i] ?? 0) + (added[i] ?? 0);
        material[start + i] = carry & 0xff;
        carry >>= 8;
      }
    }
  }
}

/** PBES2: PBKDF2, then AES or Triple DES. */
async function decryptModern(
  parameters: DerNode | undefined,
  data: Uint8Array,
  password: Password,
): Promise<Secret | undefined> {
  const { subtle } = globalThis.crypto;
  const [derivation, scheme] = children(expectTag(parameters, TAG.sequence));
  const [kind, settings] = children(expectTag(derivation, TAG.sequence));
  if (oidOf(kind) !== PBKDF2) throw unsupported('an unknown way to hash the password');
  const [salt, count, ...options] = children(expectTag(settings, TAG.sequence));
  const named = options.find(({ tag }) => tag === TAG.sequence);
  const hmac = named ? HMACS[oidOf(children(named)[0])] : 'SHA-1';
  if (hmac === undefined) throw unsupported('an unknown way to hash the password');

  const [cipher, vector] = children(expectTag(scheme, TAG.sequence));
  const oid = oidOf(cipher);
  const bits = oid === TRIPLE_DES ? 192 : AES[oid];
  if (bits === undefined) throw unsupported(`the cipher ${oid}`);
  const base = await subtle.importKey(
    'raw',
    new TextEncoder().encode(password.text),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const key = new Uint8Array(
    await subtle.deriveBits(
      {
        name: 'PBKDF2',
        hash: hmac,
        salt: new Uint8Array(octets(salt)),
        iterations: rounds(count, MAX_ROUNDS),
      },
      base,
      bits,
    ),
  );
  const iv = new Uint8Array(octets(vector));
  if (oid === TRIPLE_DES) return decryptTripleDes(data, key, iv);
  const aes = await subtle.importKey('raw', key, 'AES-CBC', false, ['decrypt']);
  try {
    return new Uint8Array(await subtle.decrypt({ name: 'AES-CBC', iv }, aes, new Uint8Array(data)));
  } catch {
    return undefined; // wrong padding
  }
}

async function decrypt(
  algorithm: DerNode | undefined,
  data: Uint8Array,
  password: Password,
): Promise<Secret> {
  const [type, parameters] = children(expectTag(algorithm, TAG.sequence));
  const oid = oidOf(type);
  let out: Secret | undefined;
  if (oid === PBES2) {
    out = await decryptModern(parameters, data, password);
  } else {
    const cipher = OLD_CIPHERS[oid];
    if (!cipher) throw unsupported(`the cipher ${oid}`);
    const [salt, count] = children(expectTag(parameters, TAG.sequence));
    const times = rounds(count, MAX_OLD_ROUNDS);
    const key = await derive(1, password.old, octets(salt), times, cipher.size);
    out = cipher.run(data, key, await derive(2, password.old, octets(salt), times, 8));
  }
  if (!out) throw wrongPassword();
  return out;
}

/** Whether the code that protects the content was made with this password. */
async function checks(mac: DerNode, content: Uint8Array, password: Secret): Promise<boolean> {
  const [info, salt, count] = children(expectTag(mac, TAG.sequence));
  const [algorithm, expected] = children(expectTag(info, TAG.sequence));
  const digest = DIGESTS[oidOf(children(expectTag(algorithm, TAG.sequence))[0])];
  if (!digest) throw unsupported('an unknown way to check the password');
  const times = count ? rounds(count, MAX_OLD_ROUNDS) : 1;
  const key = await globalThis.crypto.subtle.importKey(
    'raw',
    await derive(3, password, octets(salt), times, digest.size, digest),
    { name: 'HMAC', hash: digest.name },
    false,
    ['sign'],
  );
  const code = await globalThis.crypto.subtle.sign('HMAC', key, new Uint8Array(content));
  return sameBytes(new Uint8Array(code), octets(expected));
}

/** What a `.p12` file holds. */
export interface KeyFile {
  /** Private keys, as PKCS #8. */
  readonly keys: readonly Secret[];
  readonly certificates: readonly Certificate[];
}

interface Found {
  readonly keys: Secret[];
  readonly certificates: Certificate[];
}

async function readBags(content: Uint8Array, password: Password, found: Found): Promise<void> {
  for (const bag of children(expectTag(readDer(content), TAG.sequence))) {
    const [type, wrapped] = children(expectTag(bag, TAG.sequence));
    const [value] = children(expectTag(wrapped, 0xa0));
    const oid = oidOf(type);
    if (oid === KEY_BAG && value) {
      found.keys.push(new Uint8Array(value.bytes));
    } else if (oid === SHROUDED_KEY_BAG) {
      const [algorithm, data] = children(expectTag(value, TAG.sequence));
      found.keys.push(await decrypt(algorithm, octets(data), password));
    } else if (oid === CERTIFICATE_BAG) {
      const [kind, holder] = children(expectTag(value, TAG.sequence));
      if (oidOf(kind) !== X509_CERTIFICATE) continue;
      found.certificates.push(parseCertificate(octets(children(expectTag(holder, 0xa0))[0])));
    } else if (oid === NESTED_BAG && value) {
      await readBags(value.bytes, password, found);
    }
  }
}

/** UTF-16 with a final zero, the way of the standard. */
function wide(text: string): Secret {
  const out = new Uint8Array(text.length * 2 + 2);
  for (let i = 0; i < text.length; i += 1) {
    out[2 * i] = text.charCodeAt(i) >> 8;
    out[2 * i + 1] = text.charCodeAt(i) & 0xff;
  }
  return out;
}

/** The password in the form the file was written with; `undefined` when it is a wrong one. */
async function knownForm(
  mac: DerNode,
  content: Uint8Array,
  text: string,
): Promise<Secret | undefined> {
  const bytes = new TextEncoder().encode(text);
  const forms = [
    wide(text),
    // Old tools widen each byte of UTF-8 instead of each character: it differs for "é".
    ...(bytes.length === text.length ? [] : [wide(String.fromCharCode(...bytes))]),
    // Some write an empty password as nothing at all, without the final zero.
    ...(text === '' ? [new Uint8Array(0)] : []),
  ];
  for (const form of forms) if (await checks(mac, content, form)) return form;
  return undefined;
}

async function read(file: Uint8Array, text: string): Promise<KeyFile> {
  const [, content, mac] = children(expectTag(readDer(file), TAG.sequence));
  const [type, wrapped] = children(expectTag(content, TAG.sequence));
  // The other kind is protected by the key of a person, not by a password.
  if (oidOf(type) !== DATA) throw unsupported('a protection without password');
  const parts = octets(children(expectTag(wrapped, 0xa0))[0]);

  let password: Password = { text, old: wide(text) };
  if (mac) {
    const known = await knownForm(mac, parts, text);
    if (!known) throw wrongPassword();
    password = { text, old: known };
  }

  const found: Found = { keys: [], certificates: [] };
  for (const part of children(expectTag(readDer(parts), TAG.sequence))) {
    const [kind, holder] = children(expectTag(part, TAG.sequence));
    const oid = oidOf(kind);
    const [inner] = children(expectTag(holder, 0xa0));
    if (oid === DATA) {
      await readBags(octets(inner), password, found);
    } else if (oid === ENCRYPTED_DATA) {
      const [, encrypted] = children(expectTag(inner, TAG.sequence));
      const [, algorithm, ...data] = children(expectTag(encrypted, TAG.sequence));
      // `[0]`, whole or in pieces.
      const bytes = concat(
        data.flatMap((node) => (node.tag === 0xa0 ? children(node).map(octets) : [node.content])),
      );
      await readBags(await decrypt(algorithm, bytes, password), password, found);
    } else {
      throw unsupported('a protection without password');
    }
  }
  return found;
}

/**
 * Read a `.p12` file. Throws `WRONG_PASSWORD`, `UNSUPPORTED_FEATURE`, or `INVALID_ARGUMENT` when it
 * is not one. No message holds anything of the file or of the password.
 */
export async function readKeyFile(file: Uint8Array, password: string): Promise<KeyFile> {
  try {
    return await read(file, password);
  } catch (cause) {
    if (!(cause instanceof DerError)) throw cause;
    throw new PdfBastionError('INVALID_ARGUMENT', 'signer.p12 is not a readable .p12 file.', {
      cause,
    });
  }
}
