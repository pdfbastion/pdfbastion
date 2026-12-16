/**
 * Triple DES and RC2, to read `.p12` files: common tools still write them, and WebCrypto has
 * neither. They are weak, so nothing here encrypts. Blocks are 8 bytes, chained (CBC), with the
 * padding of PKCS #7.
 */

/** The bytes before the padding; `undefined` when it is wrong, which a wrong password gives. */
function withoutPadding(bytes: Uint8Array<ArrayBuffer>): Uint8Array<ArrayBuffer> | undefined {
  const count = bytes.at(-1) ?? 0;
  if (count < 1 || count > 8 || count > bytes.length) return undefined;
  if (!bytes.subarray(-count).every((byte) => byte === count)) return undefined;
  return bytes.slice(0, -count);
}

/** Decrypt chained blocks with `block`, which deciphers 8 bytes. */
function decryptChain(
  data: Uint8Array,
  iv: Uint8Array,
  block: (bytes: Uint8Array) => Uint8Array,
): Uint8Array<ArrayBuffer> | undefined {
  if (data.length === 0 || data.length % 8 !== 0) return undefined;
  const out = new Uint8Array(data.length);
  let previous = iv;
  for (let at = 0; at < data.length; at += 8) {
    const input = data.subarray(at, at + 8);
    out.set(
      block(input).map((byte, i) => byte ^ (previous[i] ?? 0)),
      at,
    );
    previous = input;
  }
  return withoutPadding(out);
}

// ─── DES (FIPS 46-3) ───────────────────────────────────────────────────────────────────────
// Bits are numbered from 1, as in the standard, which the tables come from.

const PC1 = [
  57, 49, 41, 33, 25, 17, 9, 1, 58, 50, 42, 34, 26, 18, 10, 2, 59, 51, 43, 35, 27, 19, 11, 3, 60,
  52, 44, 36, 63, 55, 47, 39, 31, 23, 15, 7, 62, 54, 46, 38, 30, 22, 14, 6, 61, 53, 45, 37, 29, 21,
  13, 5, 28, 20, 12, 4,
];
const PC2 = [
  14, 17, 11, 24, 1, 5, 3, 28, 15, 6, 21, 10, 23, 19, 12, 4, 26, 8, 16, 7, 27, 20, 13, 2, 41, 52,
  31, 37, 47, 55, 30, 40, 51, 45, 33, 48, 44, 49, 39, 56, 34, 53, 46, 42, 50, 36, 29, 32,
];
const ROTATIONS = [1, 1, 2, 2, 2, 2, 2, 2, 1, 2, 2, 2, 2, 2, 2, 1];
const P = [
  16, 7, 20, 21, 29, 12, 28, 17, 1, 15, 23, 26, 5, 18, 31, 10, 2, 8, 24, 14, 32, 27, 3, 9, 19, 13,
  30, 6, 22, 11, 4, 25,
];
/** 58, 50 … 2, 60 … 4, 62 … 6, 64 … 8, 57 … 1, 59 … 3, 61 … 5, 63 … 7. */
const INITIAL = [58, 60, 62, 64, 57, 59, 61, 63].flatMap((first) =>
  Array.from({ length: 8 }, (_, i) => first - 8 * i),
);
const FINAL = Array.from({ length: 64 }, (_, i) => INITIAL.indexOf(i + 1) + 1);
/** 32, 1 … 5, 4 … 9, 8 … 13 … 28 … 32, 1. */
const EXPANSION = Array.from(
  { length: 48 },
  (_, i) => ((Math.floor(i / 6) * 4 + (i % 6) + 31) % 32) + 1,
);
/** The boxes S1 to S8, each with 4 rows of 16 hexadecimal digits. */
const BOXES = [
  ['e4d12fb83a6c5907', '0f74e2d1a6cb9538', '41e8d62bfc973a50', 'fc8249175b3ea06d'],
  ['f18e6b34972dc05a', '3d47f28ec01a69b5', '0e7ba4d158c6932f', 'd8a13f42b67c05e9'],
  ['a09e63f51dc7b428', 'd709346a285ecbf1', 'd6498f30b12c5ae7', '1ad069874fe3b52c'],
  ['7de3069a1285bc4f', 'd8b56f03472c1ae9', 'a690cb7df13e5284', '3f06a1d8945bc72e'],
  ['2c417ab6853fd0e9', 'eb2c47d150fa3986', '421bad78f9c5630e', 'b8c71e2d6f09a453'],
  ['c1af92680d34e75b', 'af427c9561de0b38', '9ef528c3704a1db6', '432c95fabe17608d'],
  ['4b2ef08d3c975a61', 'd0b7491ae35c2f86', '14bdc37eaf680592', '6bd814a7950fe23c'],
  ['d2846fb1a93e50c7', '1fd8a374c56b0e92', '7b419ce206adf358', '21e74a8dfc90356b'],
];

type Bits = readonly number[];

const bitsOf = (bytes: Uint8Array): Bits =>
  Array.from(bytes).flatMap((byte) => [7, 6, 5, 4, 3, 2, 1, 0].map((i) => (byte >> i) & 1));
const pick = (bits: Bits, table: readonly number[]): Bits =>
  table.map((position) => bits[position - 1] ?? 0);
const numberOfBits = (bits: Bits): number => bits.reduce((value, bit) => value * 2 + bit, 0);

/** The 16 keys of the rounds, first to last. */
function roundKeys(key: Uint8Array): Bits[] {
  const chosen = pick(bitsOf(key), PC1);
  let left = chosen.slice(0, 28);
  let right = chosen.slice(28);
  return ROTATIONS.map((count) => {
    left = [...left.slice(count), ...left.slice(0, count)];
    right = [...right.slice(count), ...right.slice(0, count)];
    return pick([...left, ...right], PC2);
  });
}

function mix(half: Bits, key: Bits): Bits {
  const input = pick(half, EXPANSION).map((bit, i) => bit ^ (key[i] ?? 0));
  const output = BOXES.flatMap((box, i) => {
    const six = input.slice(i * 6, i * 6 + 6);
    const row = box[(six[0] ?? 0) * 2 + (six[5] ?? 0)] ?? '';
    const value = Number.parseInt(row[numberOfBits(six.slice(1, 5))] ?? '0', 16);
    return [(value >> 3) & 1, (value >> 2) & 1, (value >> 1) & 1, value & 1];
  });
  return pick(output, P);
}

/** One DES, in the direction of the order of `keys`. */
function des(block: Uint8Array, keys: readonly Bits[]): Uint8Array {
  const start = pick(bitsOf(block), INITIAL);
  let left = start.slice(0, 32);
  let right = start.slice(32);
  for (const key of keys) {
    const mixed = mix(right, key);
    [left, right] = [right, left.map((bit, i) => bit ^ (mixed[i] ?? 0))];
  }
  const end = pick([...right, ...left], FINAL);
  return Uint8Array.from({ length: 8 }, (_, i) => numberOfBits(end.slice(i * 8, i * 8 + 8)));
}

/**
 * Triple DES, with a key of 24 bytes, or 16 (the first part is then used twice). `undefined` when
 * the padding is wrong.
 */
export function decryptTripleDes(
  data: Uint8Array,
  key: Uint8Array,
  iv: Uint8Array,
): Uint8Array<ArrayBuffer> | undefined {
  const first = roundKeys(key.subarray(0, 8));
  const second = roundKeys(key.subarray(8, 16));
  const third = key.length > 16 ? roundKeys(key.subarray(16, 24)) : first;
  const [undoThird, undoFirst] = [third.toReversed(), first.toReversed()];
  return decryptChain(data, iv, (block) => des(des(des(block, undoThird), second), undoFirst));
}

// ─── RC2 (RFC 2268) ────────────────────────────────────────────────────────────────────────

/** A shuffle of the 256 bytes, from the digits of pi. */
const PI = Uint8Array.from(
  (
    'd978f9c419ddb5ed28e9fd794aa0d89dc67e37832b76538e624c6488448bfba2' +
    '179a59f587b34f1361456d8d09817d32bd8f40eb86b77b0bf09521225c6b4e82' +
    '54d66593ce60b21c7356c014a78cf1dc1275ca1f3bbee4d1423dd430a33cb626' +
    '6fbf0eda4669075727f21d9bbc944303f811c7f690ef3ee706c3d52fc8661ed7' +
    '08e8eade8052eef784aa72ac354d6a2a961ad2715a1549744b9fd05e0418a4ec' +
    'c2e0416e0f51cbcc2491af50a1f47039997c3a8523b8b47afc02365b25559731' +
    '2d5dfa98e38a92ae05df2910676cbac9d300e6cfe19ea82c6316013f58e289a9' +
    '0d38341bab33ffb0bb480c5fb9b1cd2ec5f3db47e5a59c770aa62068fe7fc1ad'
  ).match(/../g) ?? [],
  (digits) => Number.parseInt(digits, 16),
);
const pi = (index: number): number => PI[index & 0xff] ?? 0;

/** The 64 words of the key. All the bits of the key count: 40 for 5 bytes, 128 for 16. */
function expandKey(key: Uint8Array): number[] {
  const bytes = [...key];
  const size = key.length;
  while (bytes.length < 128) bytes.push(pi((bytes.at(-1) ?? 0) + (bytes.at(-size) ?? 0)));
  bytes[128 - size] = pi(bytes[128 - size] ?? 0);
  for (let i = 127 - size; i >= 0; i -= 1) {
    bytes[i] = pi((bytes[i + 1] ?? 0) ^ (bytes[i + size] ?? 0));
  }
  return Array.from({ length: 64 }, (_, i) => (bytes[2 * i] ?? 0) + 256 * (bytes[2 * i + 1] ?? 0));
}

const SHIFTS = [1, 2, 3, 5];

function rc2Block(block: Uint8Array, key: readonly number[]): Uint8Array {
  const words = [0, 1, 2, 3].map((i) => (block[2 * i] ?? 0) + 256 * (block[2 * i + 1] ?? 0));
  const word = (i: number): number => words[(i + 4) % 4] ?? 0;
  for (let round = 15; round >= 0; round -= 1) {
    for (let i = 3; i >= 0; i -= 1) {
      const shift = SHIFTS[i] ?? 0;
      const turned = ((word(i) >> shift) | (word(i) << (16 - shift))) & 0xffff;
      const chosen = (word(i - 1) & word(i - 2)) + (~word(i - 1) & 0xffff & word(i - 3));
      words[i] = (turned - (key[4 * round + i] ?? 0) - chosen) & 0xffff;
    }
    // The steps that stir the words with the key come after the 5th and the 11th round.
    if (round === 11 || round === 5) {
      for (let i = 3; i >= 0; i -= 1) {
        words[i] = (word(i) - (key[word(i - 1) & 63] ?? 0)) & 0xffff;
      }
    }
  }
  return Uint8Array.from({ length: 8 }, (_, i) =>
    i % 2 === 0 ? word(i / 2) & 0xff : word((i - 1) / 2) >> 8,
  );
}

/** RC2 with a key of 5 or 16 bytes. `undefined` when the padding is wrong. */
export function decryptRc2(
  data: Uint8Array,
  key: Uint8Array,
  iv: Uint8Array,
): Uint8Array<ArrayBuffer> | undefined {
  const words = expandKey(key);
  return decryptChain(data, iv, (block) => rc2Block(block, words));
}
