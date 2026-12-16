/**
 * The old ciphers against those of Node.js, and against values made with LibreSSL for RC2, which
 * recent versions of Node.js do not have.
 */
import { describe, expect, it } from 'vitest';

import { decryptRc2, decryptTripleDes } from './old-ciphers.ts';

// This package has no Node typings: the few Node APIs used here are typed by hand.
const cryptoModule = 'node:crypto';
const node = (await import(/* @vite-ignore */ cryptoModule)) as {
  randomBytes(size: number): Uint8Array;
  createCipheriv(
    name: string,
    key: Uint8Array,
    iv: Uint8Array,
  ): { update(data: Uint8Array): Uint8Array; final(): Uint8Array };
};

const hex = (text: string): Uint8Array =>
  Uint8Array.from(text.match(/../g) ?? [], (pair) => Number.parseInt(pair, 16));

/** `openssl enc -rc2-40-cbc` and `-rc2-cbc`: key, initialization vector, result, text. */
const RC2_VALUES = [
  ['2acc5999e5', '2844df7a1d9a0138', 'e497b29e8d03502d', ''],
  ['57f0e4c062', 'ca4428eaeaf139dc', '2843a4a4473c71b82fe9cd0ee31450b1', 'PDF Bastion'],
  [
    'b55744ff38',
    'f34cb55032d39b77',
    '133811336f47f02160af0ff3e66bae22e97a9f89c97f5c0cca73656058487e2a',
    'A text of 24 characters.',
  ],
  [
    'f369329d25',
    '4e619eba175d56e7',
    'de6c2412420eb40e2a32e7ded3befa316e4587607b6022491c412fb9549674804d7747e7eb70394907cebc45fb5ceb40',
    'Several blocks, to check that they are chained.',
  ],
  ['cb4cdc4f24d0a9f6e24cc3c3bada67b0', '901127eae128da71', 'cdb341cfa84e03f5', ''],
  [
    'e5f6259067a570aed85be947717766b9',
    '4fb246383906f977',
    'acc1e17e62834b9d088f7b8ea35a1ae7',
    'PDF Bastion',
  ],
  [
    '4ac25e240086f8775569d502a9fed2b6',
    '91d7d055059418d5',
    '2b72ffcb989b54c03e7797aa0cb355ebb99c1b5cb22fe4c34da1805109f783f5',
    'A text of 24 characters.',
  ],
  [
    '9ad6dca2a28fc4f97f6f369e1ab9e2d4',
    '93494ed2bb7a2604',
    '809dbfacdfa7abd837183bc5d9101d815a0c7d6a1fbbe8e4d84ccefcff2ec915b831841b4388ac8b4db77e196c811d72',
    'Several blocks, to check that they are chained.',
  ],
] as const;

describe('Triple DES', () => {
  it.each([
    [24, 'des-ede3-cbc'],
    [16, 'des-ede-cbc'],
  ])('reads what Node.js writes with a key of %i bytes', (size, name) => {
    for (let length = 0; length < 30; length += 1) {
      const [key, iv, data] = [size, 8, length].map((count) => node.randomBytes(count));
      if (!key || !iv || !data) throw new Error('No bytes');
      const cipher = node.createCipheriv(name, key, iv);
      const encrypted = Uint8Array.from([...cipher.update(data), ...cipher.final()]);
      expect([...(decryptTripleDes(encrypted, key, iv) ?? [-1])]).toEqual([...data]);
    }
  });

  it('refuses a wrong length', () => {
    expect(decryptTripleDes(new Uint8Array(7), new Uint8Array(24), new Uint8Array(8))).toBe(
      undefined,
    );
    expect(decryptTripleDes(new Uint8Array(0), new Uint8Array(24), new Uint8Array(8))).toBe(
      undefined,
    );
  });
});

describe('RC2', () => {
  it.each(RC2_VALUES)('reads what LibreSSL writes: key %s', (key, iv, encrypted, text) => {
    const out = decryptRc2(hex(encrypted), hex(key), hex(iv));
    expect(new TextDecoder().decode(out)).toBe(text);
  });
});
