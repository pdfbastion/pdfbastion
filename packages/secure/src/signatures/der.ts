/**
 * A reader for ASN.1 DER, the encoding of certificates and signatures (X.690). It also reads the
 * indefinite lengths and split strings of BER, which some signing tools write. Every length is
 * checked against the bytes at hand: the input is untrusted.
 */

/** The bytes are not the ASN.1 structure expected. */
export class DerError extends Error {
  override readonly name = 'DerError';
}

/** One element: a tag, and its content. */
export interface DerNode {
  /** First byte: class, constructed bit and number. `0x30` is a SEQUENCE, `0xa0` is `[0]`. */
  readonly tag: number;
  /** The whole element, header included. */
  readonly bytes: Uint8Array;
  readonly content: Uint8Array;
}

export const TAG = {
  boolean: 0x01,
  integer: 0x02,
  bitString: 0x03,
  octetString: 0x04,
  oid: 0x06,
  sequence: 0x30,
  set: 0x31,
} as const;

const CONSTRUCTED = 0x20;
const MAX_DEPTH = 32;

function readAt(
  bytes: Uint8Array,
  start: number,
  depth: number,
): { readonly node: DerNode; readonly end: number } {
  if (depth > MAX_DEPTH) throw new DerError('Nested too deeply.');
  const tag = bytes[start];
  const first = bytes[start + 1];
  if (tag === undefined || first === undefined) throw new DerError('Unexpected end.');
  if ((tag & 0x1f) === 0x1f) throw new DerError('Unsupported tag.');
  let offset = start + 2;
  if (first === 0x80) {
    if ((tag & CONSTRUCTED) === 0) throw new DerError('Indefinite length of a primitive.');
    const contentStart = offset;
    for (;;) {
      if (bytes[offset] === 0 && bytes[offset + 1] === 0) {
        return {
          node: {
            tag,
            bytes: bytes.subarray(start, offset + 2),
            content: bytes.subarray(contentStart, offset),
          },
          end: offset + 2,
        };
      }
      offset = readAt(bytes, offset, depth + 1).end;
    }
  }
  let length = first;
  if (first > 0x80) {
    const count = first & 0x7f;
    if (count > 4) throw new DerError('Length too large.');
    length = 0;
    for (let i = 0; i < count; i += 1) {
      const byte = bytes[offset + i];
      if (byte === undefined) throw new DerError('Unexpected end.');
      length = length * 256 + byte;
    }
    offset += count;
  }
  const end = offset + length;
  if (end > bytes.length) throw new DerError('Unexpected end.');
  return {
    node: { tag, bytes: bytes.subarray(start, end), content: bytes.subarray(offset, end) },
    end,
  };
}

/** The element at the start of `bytes`; what follows it is ignored. */
export function readDer(bytes: Uint8Array): DerNode {
  return readAt(bytes, 0, 0).node;
}

/** The elements inside a constructed element. */
export function children(node: DerNode): DerNode[] {
  if ((node.tag & CONSTRUCTED) === 0) throw new DerError('Expected a constructed element.');
  const out: DerNode[] = [];
  let offset = 0;
  while (offset < node.content.length) {
    const { node: child, end } = readAt(node.content, offset, 0);
    out.push(child);
    offset = end;
  }
  return out;
}

/** `node` when it has this tag; throws otherwise. */
export function expectTag(node: DerNode | undefined, tag: number): DerNode {
  if (node?.tag !== tag) throw new DerError(`Expected tag 0x${tag.toString(16)}.`);
  return node;
}

export function oidOf(node: DerNode | undefined): string {
  const { content } = expectTag(node, TAG.oid);
  const arcs: number[] = [];
  let value = 0;
  for (const byte of content) {
    value = value * 128 + (byte & 0x7f);
    if (value > Number.MAX_SAFE_INTEGER / 256) throw new DerError('Object identifier too large.');
    if (byte < 0x80) {
      arcs.push(value);
      value = 0;
    }
  }
  const [first = 0, ...rest] = arcs;
  const root = Math.min(2, Math.floor(first / 40));
  return [root, first - root * 40, ...rest].join('.');
}

/** A small non-negative INTEGER. */
export function smallInteger(node: DerNode | undefined): number {
  const { content } = expectTag(node, TAG.integer);
  if (content.length === 0 || content.length > 4 || (content[0] ?? 0) > 0x7f) {
    throw new DerError('Expected a small integer.');
  }
  return content.reduce((value, byte) => value * 256 + byte, 0);
}

/** An OCTET STRING's bytes; BER may split it in pieces. */
export function octets(node: DerNode | undefined): Uint8Array {
  if (node?.tag !== (TAG.octetString | CONSTRUCTED)) {
    return expectTag(node, TAG.octetString).content;
  }
  return concat(children(node).map((part) => expectTag(part, TAG.octetString).content));
}

/** A BIT STRING holding whole bytes, such as a signature. */
export function bitStringBytes(node: DerNode | undefined): Uint8Array {
  const { content } = expectTag(node, TAG.bitString);
  if (content[0] !== 0) throw new DerError('Expected whole bytes.');
  return content.subarray(1);
}

export function concat(parts: readonly Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((size, part) => size + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

export function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((byte, i) => byte === b[i]);
}

/** Write one element. */
export function encodeDer(tag: number, ...content: readonly Uint8Array[]): Uint8Array<ArrayBuffer> {
  const body = concat(content);
  const length: number[] = [];
  if (body.length < 0x80) {
    length.push(body.length);
  } else {
    for (let rest = body.length; rest > 0; rest = Math.floor(rest / 256)) {
      length.unshift(rest % 256);
    }
    length.unshift(0x80 | length.length);
  }
  return concat([Uint8Array.of(tag, ...length), body]);
}

/** Write an OBJECT IDENTIFIER: `1.2.840.113549.1.7.2`. */
export function encodeOid(oid: string): Uint8Array<ArrayBuffer> {
  const [first = 0, second = 0, ...rest] = oid.split('.').map(Number);
  const bytes = [first * 40 + second, ...rest].flatMap((arc) => {
    const digits = [arc % 128];
    for (let left = Math.floor(arc / 128); left > 0; left = Math.floor(left / 128)) {
      digits.unshift((left % 128) + 128);
    }
    return digits;
  });
  return encodeDer(TAG.oid, Uint8Array.from(bytes));
}

/** Write a positive INTEGER from its bytes, most significant first. */
export function encodeInteger(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  const start = bytes.findIndex((byte) => byte !== 0);
  const value = start < 0 ? Uint8Array.of(0) : bytes.subarray(start);
  // A first bit of 1 would make it negative.
  return encodeDer(TAG.integer, ...((value[0] ?? 0) > 0x7f ? [Uint8Array.of(0)] : []), value);
}

/** A UTCTime or GeneralizedTime. */
export function timeOf(node: DerNode | undefined): Date {
  const text = node ? new TextDecoder('latin1').decode(node.content) : '';
  const match =
    node?.tag === 0x17
      ? /^(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)?Z$/.exec(text)
      : node?.tag === 0x18
        ? /^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)?(?:\.\d+)?Z$/.exec(text)
        : null;
  if (!match) throw new DerError('Expected a time.');
  const [year = 0, month = 1, day = 1, hour = 0, minute = 0, second = 0] = match
    .slice(1)
    .map((part: string | undefined) => Number(part ?? 0));
  // Two-digit years run from 1950 to 2049 (RFC 5280 §4.1.2.5.1).
  const full = node?.tag === 0x17 ? year + (year < 50 ? 2000 : 1900) : year;
  return new Date(Date.UTC(full, month - 1, day, hour, minute, second));
}
