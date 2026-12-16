/**
 * ECDSA keys without their public part, which Firefox refuses, completed from the certificate.
 */
import { expect, it } from 'vitest';

import { type Certificate, completeKey } from './certificate.ts';
import { children, encodeDer, octets, readDer } from './der.ts';

it.each(['P-256', 'P-384', 'P-521'])('completes a %s key', async (namedCurve) => {
  const { subtle } = globalThis.crypto;
  const algorithm = { name: 'ECDSA', namedCurve, hash: 'SHA-256' };
  const pair = await subtle.generateKey(algorithm, true, ['sign', 'verify']);
  const whole = new Uint8Array(await subtle.exportKey('pkcs8', pair.privateKey));
  const certificate = {
    publicKey: readDer(new Uint8Array(await subtle.exportKey('spki', pair.publicKey))),
  } as Certificate;

  const [version, kind, key] = children(readDer(whole));
  const inner = children(readDer(octets(key))).slice(0, 2);
  const short = encodeDer(
    0x30,
    ...[version, kind].map((node) => node?.bytes ?? new Uint8Array(0)),
    encodeDer(0x04, encodeDer(0x30, ...inner.map(({ bytes }) => bytes))),
  );
  expect(completeKey(whole, certificate)).toEqual(whole);
  const completed = completeKey(short, certificate);
  const imported = await subtle.importKey('pkcs8', completed, algorithm, false, ['sign']);
  const data = Uint8Array.of(1, 2, 3);
  const value = await subtle.sign(algorithm, imported, data);
  expect(await subtle.verify(algorithm, pair.publicKey, value, data)).toBe(true);
});
