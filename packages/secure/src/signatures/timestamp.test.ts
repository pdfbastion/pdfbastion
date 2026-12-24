/**
 * The `timestamp` option of `addSignature()`, and how `verifySignatures()` reports it. The authority
 * is `test-corpus/timestamps/`: its answers are written here and, where there is one, by the
 * `openssl ts` command, which also checks ours.
 */
import { configure, isPdfBastionError, type PdfBastionError } from '@pdfbastion/core';
import { samplePdf } from '@pdfbastion/test-utils';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { addSignature, type TimestampFunction, verifySignatures } from '../index.ts';
import type { Certificate } from './certificate.ts';
import { DATA, parseSignedData } from './cms.ts';
import {
  children,
  concat,
  type DerNode,
  encodeDer,
  encodeInteger,
  encodeOid,
  readDer,
  TAG,
} from './der.ts';
import { readKeyFile } from './pkcs12.ts';
import { findToken } from './timestamp.ts';

// This package has no Node typings: the few Node APIs used here are typed by hand.
const [fsModule, childModule, osModule] = ['node:fs', 'node:child_process', 'node:os'];
const fs = (await import(/* @vite-ignore */ fsModule)) as {
  readFileSync(path: URL | string): Uint8Array;
  writeFileSync(path: string, data: Uint8Array | string): void;
  mkdtempSync(prefix: string): string;
  rmSync(path: string, options: { recursive: boolean }): void;
};
const child = (await import(/* @vite-ignore */ childModule)) as {
  spawnSync(
    command: string,
    args: string[],
  ): {
    status: number | null;
    stdout: Uint8Array | null;
    stderr: Uint8Array;
  };
};
const os = (await import(/* @vite-ignore */ osModule)) as { tmpdir(): string };

const CORPUS = new URL('../../../../test-corpus/', import.meta.url);
const corpus = (name: string): Uint8Array<ArrayBuffer> =>
  new Uint8Array(fs.readFileSync(new URL(name, CORPUS)));
const signer = { p12: corpus('signers/p256.p12'), password: 'secret' };
const signerRoot = corpus('signers/root.pem');
const authorityRoot = corpus('timestamps/root.pem');

let file: Uint8Array;
beforeAll(async () => {
  configure({ workers: { enabled: false } });
  file = await samplePdf();
});
afterAll(() => {
  configure({ workers: { enabled: true } });
});
afterEach(() => {
  vi.useRealTimers();
});

// ─── an authority ──────────────────────────────────────────────────────────────────────────

const sequence = (...parts: Uint8Array[]): Uint8Array<ArrayBuffer> =>
  encodeDer(TAG.sequence, ...parts);
const SHA256 = sequence(encodeOid('2.16.840.1.101.3.4.2.1'), encodeDer(0x05));
const INFO = '1.2.840.113549.1.9.16.1.4';
const digest = async (data: Uint8Array): Promise<Uint8Array> =>
  new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array(data)));

interface Behavior {
  readonly name?: 'authority' | 'other';
  readonly date?: string;
  readonly status?: number;
  readonly nonce?: Uint8Array;
  readonly imprint?: Uint8Array;
  readonly withAttributes?: boolean;
  readonly change?: (value: Uint8Array) => Uint8Array;
}

/** Answers requests as an authority does, or wrongly. */
function authority({
  name = 'authority',
  date = '20300102030405Z',
  status = 0,
  nonce,
  imprint,
  withAttributes = true,
  change = (value) => value,
}: Behavior = {}): TimestampFunction {
  return async (request) => {
    const { keys, certificates } = await readKeyFile(corpus(`timestamps/${name}.p12`), 'secret');
    const [certificate] = certificates as [Certificate];
    const key = await crypto.subtle.importKey(
      'pkcs8',
      keys[0] as Uint8Array<ArrayBuffer>,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['sign'],
    );
    const [, asked, number] = children(readDer(request)) as [DerNode, DerNode, DerNode];
    const content = sequence(
      encodeInteger(Uint8Array.of(1)),
      encodeOid('1.2.3.4'),
      imprint ? sequence(SHA256, encodeDer(TAG.octetString, imprint)) : asked.bytes,
      encodeInteger(Uint8Array.of(7)),
      encodeDer(0x18, new TextEncoder().encode(date)),
      nonce ?? number.bytes,
    );
    const attribute = (oid: string, value: Uint8Array): Uint8Array =>
      sequence(encodeOid(oid), encodeDer(TAG.set, value));
    const attributes = concat([
      attribute('1.2.840.113549.1.9.3', encodeOid(INFO)),
      attribute('1.2.840.113549.1.9.4', encodeDer(TAG.octetString, await digest(content))),
    ]);
    const signed = withAttributes ? encodeDer(TAG.set, attributes) : content;
    const value = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, signed));
    const token = sequence(
      encodeOid('1.2.840.113549.1.7.2'),
      encodeDer(
        0xa0,
        sequence(
          encodeInteger(Uint8Array.of(3)),
          encodeDer(TAG.set, SHA256),
          sequence(encodeOid(INFO), encodeDer(0xa0, encodeDer(TAG.octetString, content))),
          encodeDer(0xa0, ...certificates.map(({ bytes }) => bytes)),
          encodeDer(
            TAG.set,
            sequence(
              encodeInteger(Uint8Array.of(1)),
              sequence(certificate.issuer, encodeDer(TAG.integer, certificate.serial)),
              SHA256,
              ...(withAttributes ? [encodeDer(0xa0, attributes)] : []),
              sequence(encodeOid('1.2.840.113549.1.1.1'), encodeDer(0x05)),
              encodeDer(TAG.octetString, change(value)),
            ),
          ),
        ),
      ),
    );
    return sequence(sequence(encodeInteger(Uint8Array.of(status))), ...(status > 1 ? [] : [token]));
  };
}

async function rejection(promise: Promise<unknown>): Promise<PdfBastionError> {
  const error: unknown = await promise.catch((cause: unknown) => cause);
  if (isPdfBastionError(error)) return error;
  throw error instanceof Error ? error : new Error('Expected a rejection');
}

/** The CMS signature of a file with one signature. */
function signatureOf(signed: Uint8Array): { start: number; cms: Uint8Array } {
  const text = new TextDecoder('latin1').decode(signed);
  const [, start = 0, end = 0] = (/\/ByteRange \[ ?(\d+) (\d+) (\d+)/.exec(text) ?? [])
    .slice(1)
    .map(Number);
  const pairs = text.slice(start + 1, end - 1).match(/../g) ?? [];
  return { start, cms: Uint8Array.from(pairs, (pair) => Number.parseInt(pair, 16)) };
}

/** Change a byte of the token, which the signature does not cover. */
function withChangedToken(signed: Uint8Array, at: (token: Uint8Array) => number): Uint8Array {
  const { start, cms } = signatureOf(signed);
  const { unsigned } = parseSignedData(cms, DATA);
  const token = (unsigned && findToken(unsigned)) ?? new Uint8Array();
  const index = token.byteOffset - cms.byteOffset + at(token);
  const out = signed.slice();
  const hex = ((cms[index] ?? 0) ^ 1).toString(16).padStart(2, '0');
  out.set(new TextEncoder().encode(hex), start + 1 + index * 2);
  return out;
}

const AFTER = new Date('2031-01-01T00:00:00Z');

describe('addSignature with a timestamp', () => {
  it('adds the date of the authority', async () => {
    const timestamp = vi.fn(authority());
    const signed = await addSignature(file, { signer, timestamp });
    expect(timestamp).toHaveBeenCalledTimes(1);
    // Nothing of the document goes out: a hash and a number.
    expect(timestamp.mock.calls[0]?.[0].length).toBeLessThan(80);

    vi.useFakeTimers({ now: AFTER, toFake: ['Date'] });
    const [report] = await verifySignatures(signed, { trusted: [signerRoot, authorityRoot] });
    expect(report).toMatchObject({ status: 'valid', trusted: true });
    expect(report?.timestamp).toMatchObject({
      time: new Date('2030-01-02T03:04:05Z'),
      authority: { subject: 'CN=Timestamp Authority, O=PDF Bastion Tests' },
      intact: true,
      trusted: true,
    });
  });

  it('accepts an ArrayBuffer', async () => {
    const answer = authority();
    const signed = await addSignature(file, {
      signer,
      timestamp: async (request) => new Uint8Array(await answer(request)).slice().buffer,
    });
    expect((await verifySignatures(signed))[0]?.timestamp?.intact).toBe(true);
  });

  it('never gives a file with a wrong timestamp', async () => {
    const down = new Error('No network');
    const cases: [TimestampFunction, string][] = [
      [() => Promise.reject(down), 'timestamp() failed'],
      [() => Promise.resolve('x' as never), 'must give the bytes'],
      [() => Promise.resolve(new TextEncoder().encode('<html>')), 'did not give the answer'],
      [() => Promise.resolve(new Uint8Array()), 'did not give the answer'],
      [authority({ status: 2 }), 'refused the request (status 2)'],
      [authority({ imprint: new Uint8Array(32) }), 'not one of this signature'],
      [authority({ nonce: encodeInteger(Uint8Array.of(9)) }), 'not one of this signature'],
      [authority({ change: (value) => value.map((byte) => byte ^ 1) }), 'not one of this'],
      [authority({ withAttributes: false }), 'did not give the answer'],
      [authority({ name: 'other' }), 'not one of a timestamp authority'],
    ];
    for (const [timestamp, message] of cases) {
      const error = await rejection(addSignature(file, { signer, timestamp }));
      expect(error.message).toContain(message);
      expect(error.code).toBe('TIMESTAMP_FAILED');
    }
    const error = await rejection(
      addSignature(file, { signer, timestamp: () => Promise.reject(down) }),
    );
    expect(error.cause).toBe(down);
  });

  it('refuses anything but a function', async () => {
    const timestamp = 'https://example.com' as never;
    const error = await rejection(addSignature(file, { signer, timestamp }));
    expect(error.code).toBe('INVALID_ARGUMENT');
  });
});

describe('verifySignatures with a timestamp', () => {
  let signed: Uint8Array;
  beforeAll(async () => {
    signed = await addSignature(file, { signer, timestamp: authority() });
  });

  it('says nothing about trust without certificates', async () => {
    const [report] = await verifySignatures(signed);
    expect(report).toMatchObject({ status: 'valid', timestamp: { intact: true } });
    expect(report?.timestamp).not.toHaveProperty('trusted');
  });

  it('does not trust an unknown authority, and keeps the status of the signature', async () => {
    vi.useFakeTimers({ now: AFTER, toFake: ['Date'] });
    const [report] = await verifySignatures(signed, { trusted: [signerRoot] });
    expect(report).toMatchObject({
      status: 'valid',
      trusted: true,
      timestamp: { intact: true, trusted: false },
    });
  });

  it('does not trust a date in the future', async () => {
    const [report] = await verifySignatures(signed, { trusted: [signerRoot, authorityRoot] });
    expect(report?.timestamp).toMatchObject({ intact: true, trusted: false });
  });

  it('checks the certificate of the signer at the date of a trusted timestamp only', async () => {
    const end = (await verifySignatures(signed))[0]?.signer?.validTo ?? new Date();
    const after = new Date(end.getTime() + 86_400_000);
    const late = await addSignature(file, {
      signer,
      timestamp: authority({ date: after.toISOString().replace(/[-:T]|\.\d+/g, '') }),
    });
    vi.useFakeTimers({ now: new Date(after.getTime() + 86_400_000), toFake: ['Date'] });
    // The signer says that the certificate was valid.
    const [claimed] = await verifySignatures(late, { trusted: [signerRoot] });
    expect(claimed).toMatchObject({ status: 'valid', timestamp: { trusted: false } });
    const [report] = await verifySignatures(late, { trusted: [signerRoot, authorityRoot] });
    expect(report).toMatchObject({
      status: 'unknown',
      problems: ['CERTIFICATE_EXPIRED', 'UNTRUSTED_SIGNER'],
      timestamp: { trusted: true },
    });
  });

  it('does not trust an authority at a date when it did not exist', async () => {
    const early = await addSignature(file, {
      signer,
      timestamp: authority({ date: '20200102030405Z' }),
    });
    const [report] = await verifySignatures(early, { trusted: [signerRoot, authorityRoot] });
    expect(report).toMatchObject({ status: 'valid', timestamp: { trusted: false } });
  });

  it('reports a changed timestamp, and one that cannot be read', async () => {
    const last = withChangedToken(signed, (token) => token.length - 1);
    expect((await verifySignatures(last))[0]).toMatchObject({
      status: 'valid',
      timestamp: { intact: false },
    });
    const broken = withChangedToken(signed, () => 4);
    const [report] = await verifySignatures(broken);
    expect(report?.status).toBe('valid');
    expect(report).not.toHaveProperty('timestamp');
  });
});

// ─── OpenSSL ───────────────────────────────────────────────────────────────────────────────

// LibreSSL, the `openssl` of macOS, signs its answers with SHA-1.
const command = ['openssl', '/opt/homebrew/opt/openssl@3/bin/openssl'].find((name) => {
  const { stdout } = child.spawnSync(name, ['version']);
  return new TextDecoder().decode(stdout ?? undefined).startsWith('OpenSSL 3');
});

describe.runIf(command !== undefined)('with openssl ts', () => {
  let directory: string;
  const path = (name: string): string => `${directory}/${name}`;
  const openssl = (...args: string[]): void => {
    const { status, stderr } = child.spawnSync(command ?? '', args);
    if (status !== 0) throw new Error(new TextDecoder().decode(stderr));
  };
  beforeAll(() => {
    directory = fs.mkdtempSync(`${os.tmpdir()}/pdfbastion-timestamp-`);
    fs.writeFileSync(path('p12'), corpus('timestamps/authority.p12'));
    const password = ['-passin', 'pass:secret'];
    openssl('pkcs12', '-in', path('p12'), ...password, '-nodes', '-nocerts', '-out', path('key'));
    openssl('pkcs12', '-in', path('p12'), ...password, '-nokeys', '-clcerts', '-out', path('pem'));
    fs.writeFileSync(path('root'), authorityRoot);
    fs.writeFileSync(path('serial'), '01\n');
    fs.writeFileSync(
      path('config'),
      `[tsa]\ndefault_tsa=t\n[t]\nserial=${path('serial')}\nsigner_cert=${path('pem')}\ncerts=${path('root')}\nsigner_key=${path('key')}\nsigner_digest=sha256\ndefault_policy=1.2.3.4\ndigests=sha256\naccuracy=secs:1\nordering=yes\ntsa_name=yes\ness_cert_id_chain=no\n`,
    );
  });
  afterAll(() => {
    fs.rmSync(directory, { recursive: true });
  });

  it('reads its answers, and it accepts the token in the file', async () => {
    const before = Date.now() - 2000;
    const signed = await addSignature(file, {
      signer,
      timestamp: (request) => {
        fs.writeFileSync(path('request'), request);
        openssl(
          'ts', '-reply', '-config', path('config'), '-queryfile', path('request'),
          '-out', path('answer'),
        ); // prettier-ignore
        return Promise.resolve(fs.readFileSync(path('answer')));
      },
    });
    const [report] = await verifySignatures(signed, { trusted: [signerRoot, authorityRoot] });
    expect(report).toMatchObject({ status: 'valid', timestamp: { intact: true, trusted: true } });
    const time = report?.timestamp?.time.getTime() ?? 0;
    expect(time).toBeGreaterThan(before);
    expect(time).toBeLessThanOrEqual(Date.now());

    // Taken out of the file: it is one of the value of the signature.
    const data = parseSignedData(signatureOf(signed).cms, DATA);
    fs.writeFileSync(path('value'), data.signature);
    fs.writeFileSync(
      path('token'),
      (data.unsigned && findToken(data.unsigned)) ?? new Uint8Array(),
    );
    openssl(
      'ts', '-verify', '-data', path('value'), '-in', path('token'), '-token_in',
      '-CAfile', path('root'),
    ); // prettier-ignore
  });
});
