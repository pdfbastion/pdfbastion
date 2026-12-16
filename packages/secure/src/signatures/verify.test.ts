/**
 * `verifySignatures()` against files signed by OpenSSL (`test-corpus/signed/`), and against the
 * ways a signed file can be altered.
 */
import { configure, pdf, use } from '@pdfbastion/core';
import { samplePdf } from '@pdfbastion/test-utils';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { securePlugin, type SignatureReport, verifySignatures } from '../index.ts';

// This package has no Node typings: the few Node APIs used here are typed by hand.
const fsModule = 'node:fs/promises';
const fs = (await import(/* @vite-ignore */ fsModule)) as {
  readFile(path: URL): Promise<Uint8Array>;
};

const file = async (name: string): Promise<Uint8Array> =>
  new Uint8Array(
    await fs.readFile(new URL(`../../../../test-corpus/signed/${name}`, import.meta.url)),
  );

/** One character per byte, so indexes match. */
const textOf = (bytes: Uint8Array): string =>
  Array.from(bytes, (byte) => String.fromCharCode(byte)).join('');

async function verifyOne(
  input: string | Uint8Array,
  ...trusted: Uint8Array[]
): Promise<SignatureReport> {
  const bytes = typeof input === 'string' ? await file(input) : input;
  const reports = await verifySignatures(bytes, { trusted });
  expect(reports).toHaveLength(1);
  return reports[0] as SignatureReport;
}

/** Replace text by text of the same length, so nothing moves. */
function patch(bytes: Uint8Array, from: string, to: string): Uint8Array {
  expect(to).toHaveLength(from.length);
  const at = textOf(bytes).indexOf(from);
  expect(at).toBeGreaterThan(-1);
  const out = new Uint8Array(bytes);
  out.set(new TextEncoder().encode(to), at);
  return out;
}

let root: Uint8Array;
let rsa: Uint8Array;

// Each call starts a worker that loads PDFium: far too slow for this many files on CI runners.
// One test below runs with workers.
beforeAll(async () => {
  configure({ workers: { enabled: false } });
  [root, rsa] = await Promise.all([file('root.pem'), file('rsa.pdf')]);
});

afterAll(() => {
  configure({ workers: { enabled: true } });
});

describe('valid signatures', () => {
  it('reads the file in a worker when there are some', async () => {
    configure({ workers: { enabled: true } });
    try {
      expect(await verifyOne(rsa, root)).toMatchObject({ field: 'Signature1', status: 'valid' });
    } finally {
      configure({ workers: { enabled: false } });
    }
  });

  it('reports who signed, when, where and why', async () => {
    expect(await verifyOne(rsa, root)).toEqual({
      field: 'Signature1',
      page: 1,
      subFilter: 'adbe.pkcs7.detached',
      signedAt: expect.any(Date) as Date,
      reason: 'I approve this contract',
      signer: {
        subject: 'CN=Ann Smith, O=Société Exemple\\, SA, C=FR',
        issuer: 'CN=Test Intermediate, O=PDF Bastion Tests, C=FR',
        serialNumber: expect.stringMatching(/^[0-9A-F]{30,40}$/) as string,
        validFrom: new Date('2026-01-01T00:00:00.000Z'),
        validTo: new Date('2046-01-01T00:00:00.000Z'),
      },
      intact: true,
      coversWholeFile: true,
      trusted: true,
      status: 'valid',
      problems: [],
    });
  });

  it.each([
    ['cades.pdf'], // names the certificate in the signed attributes
    ['pss.pdf'], // RSA-PSS, SHA-384
    ['ecdsa-p256.pdf'],
    ['ecdsa-p384.pdf'], // SHA-512, signer given by key identifier
    ['no-attributes.pdf'], // the document itself is signed
    ['indefinite-length.pdf'], // BER
  ])('accepts %s', async (name) => {
    const report = await verifyOne(name, root);
    expect(report).toMatchObject({ status: 'valid', intact: true, trusted: true, problems: [] });
  });

  it('takes the date from the file when the signature has none', async () => {
    const { signedAt } = await verifyOne('no-attributes.pdf');
    expect(signedAt).toEqual(new Date('2026-06-01T10:00:00.000Z'));
  });

  it('checks an encrypted file', async () => {
    const [report] = await verifySignatures(await file('encrypted.pdf'), {
      password: 'secret',
      trusted: [root],
    });
    // The generator leaves this file's strings unencrypted, so its texts read as noise here.
    expect(report).toMatchObject({ page: 1, status: 'valid', trusted: true });
  });

  it('takes the password with the file, as compare() does', async () => {
    const input = await file('encrypted.pdf');
    const [report] = await verifySignatures({ input, password: 'secret' });
    expect(report).toMatchObject({ page: 1, intact: true });
    await expect(
      verifySignatures({ input, password: 'nope' }, { password: 'secret' }),
    ).rejects.toMatchObject({ code: 'WRONG_PASSWORD' });
    await expect(verifySignatures({ input, pasword: 'x' } as never)).rejects.toMatchObject({
      code: 'INVALID_ARGUMENT',
    });
  });

  it('gives an empty list for a file without signature', async () => {
    expect(await verifySignatures(await samplePdf({ pages: 1 }))).toEqual([]);
    const unsigned = await samplePdf({ pages: 1, fields: [{ name: 'name', page: 1 }] });
    expect(await verifySignatures(unsigned)).toEqual([]);
  });
});

describe('altered files', () => {
  it('detects one changed byte, before or after the signature', async () => {
    for (const changed of [
      patch(rsa, '/MediaBox [ 0 0 300 200 ]', '/MediaBox [ 0 0 300 201 ]'),
      patch(rsa, '/T (Signature1)', '/T (Signature2)'),
    ]) {
      expect(await verifyOne(changed, root)).toMatchObject({
        status: 'invalid',
        intact: false,
        trusted: false,
        problems: ['DIGEST_MISMATCH', 'UNTRUSTED_SIGNER'],
      });
    }
  });

  it('detects a changed file when the document itself is signed', async () => {
    const changed = patch(await file('no-attributes.pdf'), '0 0 300 200', '0 0 300 201');
    expect(await verifyOne(changed)).toMatchObject({
      status: 'invalid',
      problems: ['SIGNATURE_MISMATCH'],
    });
  });

  it('detects changed signed attributes and a changed signature value', async () => {
    const text = textOf(rsa);
    // The signing date inside the signature: UTCTime, "26…Z".
    const date = /170d(32[0-9a-f]{22}5a)/g;
    const inAttributes = [...text.matchAll(date)].at(-1)?.[0] ?? '';
    const redated = new Uint8Array(rsa);
    const at = text.lastIndexOf(inAttributes) + 10;
    redated[at + 1] = redated[at + 1] === 0x31 ? 0x32 : 0x31;
    expect((await verifyOne(redated)).problems).toEqual(['SIGNATURE_MISMATCH']);

    const value = /([0-9a-f]{8})0+>/.exec(text);
    const last = (value?.index ?? 0) + 2;
    const broken = new Uint8Array(rsa);
    broken[last] = broken[last] === 0x31 ? 0x32 : 0x31;
    expect(await verifyOne(broken)).toMatchObject({
      status: 'invalid',
      problems: ['SIGNATURE_MISMATCH'],
    });
  });

  it('does not call valid a file changed by an update after signing', async () => {
    const updated = await pdf(rsa)
      .addText({ text: 'The price is 900 euros.', at: { x: 40, y: 60 } })
      .save({ incremental: true });
    expect(await verifyOne(updated, root)).toMatchObject({
      status: 'unknown',
      intact: true,
      coversWholeFile: false,
      trusted: true,
      problems: ['CHANGED_AFTER_SIGNING'],
    });
  });

  it('refuses a byte range leaving out more than the signature', async () => {
    const [range = '', gapStart = '', gapEnd = '', tail = ''] =
      /\[0 (\d+) (\d+) (\d+) +\]/.exec(textOf(rsa)) ?? [];
    const write = (text: string): Uint8Array =>
      patch(rsa, range, `${`[${text}`.padEnd(range.length - 1)}]`);
    const [a, b, c] = [Number(gapStart), Number(gapEnd), Number(tail)];
    for (const text of [
      `0 ${a - 40} ${b} ${c}`, // hides what comes before the signature
      `0 ${a} ${b + 40} ${c - 40}`, // and after it
      `10 ${a - 10} ${b} ${c}`, // does not start at the first byte
      `0 ${a} ${b} ${c + 1000}`, // past the end
      `0 ${b} ${a} ${c}`, // overlaps
      `0 ${a} ${b}`,
      `0 ${a} ${b} ${c} 0`,
      `0 ${a} ${b} -${c}`,
      ``,
    ]) {
      expect(await verifyOne(write(text), root), text).toMatchObject({
        status: 'invalid',
        intact: false,
        coversWholeFile: false,
        trusted: false,
        problems: ['INVALID_BYTE_RANGE'],
      });
    }
  });

  it('never throws nor accepts when the signature is damaged', async () => {
    const start = textOf(rsa).indexOf('/Contents <') + 11;
    const outcomes = new Set<string>();
    // Every structural byte of the first part, then a sample of the rest.
    for (let i = 0; i < 4000; i += i < 200 ? 2 : 61) {
      const damaged = new Uint8Array(rsa);
      damaged[start + i] = damaged[start + i] === 0x66 ? 0x30 : 0x66;
      const report = await verifyOne(damaged, root);
      outcomes.add(report.status);
      // Parts that are not signed may change (e.g. a chain certificate), but then not be trusted.
      if (report.status === 'valid') expect(report.trusted).toBe(true);
    }
    expect(outcomes).toContain('unknown');
    expect(outcomes).toContain('invalid');
  }, 60_000);
});

describe('several signatures', () => {
  it('reports each one; only the last covers the whole file', async () => {
    const reports = await verifySignatures(await file('two-signatures.pdf'), { trusted: [root] });
    expect(reports).toMatchObject([
      {
        field: 'Signature1',
        intact: true,
        trusted: true,
        coversWholeFile: false,
        status: 'unknown',
        problems: ['CHANGED_AFTER_SIGNING'],
      },
      {
        field: 'Signature2',
        signer: { subject: 'CN=Bob P-256' },
        coversWholeFile: true,
        status: 'valid',
      },
    ]);
  });
});

describe('trust', () => {
  it('says nothing about trust when no certificate is given', async () => {
    for (const options of [{}, { trusted: [] }]) {
      const [report] = await verifySignatures(rsa, options);
      expect(report?.status).toBe('valid');
      expect(report).not.toHaveProperty('trusted');
    }
  });

  it('accepts a root (PEM or DER), an intermediate or the signer itself', async () => {
    for (const name of ['root.pem', 'root.der', 'intermediate.pem', 'ann.pem']) {
      expect((await verifyOne(rsa, await file(name))).trusted, name).toBe(true);
    }
  });

  it('refuses another authority, even with the same name', async () => {
    expect(await verifyOne(rsa, await file('stranger.pem'))).toMatchObject({
      intact: true,
      trusted: false,
      status: 'unknown',
      problems: ['UNTRUSTED_SIGNER'],
    });
  });

  it('refuses a certificate issued by one that may not issue any', async () => {
    const report = await verifyOne('forged-chain.pdf', root);
    expect(report).toMatchObject({
      signer: { subject: 'CN=Ann Smith' },
      intact: true,
      trusted: false,
      problems: ['UNTRUSTED_SIGNER'],
    });
  });

  it('refuses a chain longer than an authority allows', async () => {
    const report = await verifyOne('deep-chain.pdf', root);
    expect(report).toMatchObject({ intact: true, trusted: false, problems: ['UNTRUSTED_SIGNER'] });
    // The same chain is fine up to the authority itself, when it is the one trusted.
    expect((await verifyOne('deep-chain.pdf', await file('deeper.pem'))).trusted).toBe(true);
  });

  it('reports a certificate out of its dates', async () => {
    const report = await verifyOne('expired.pdf', root);
    expect(report.status).toBe('unknown');
    expect(report.problems).toEqual(['CERTIFICATE_EXPIRED', 'UNTRUSTED_SIGNER']);
  });

  it('rejects a file that is not a certificate', async () => {
    for (const bytes of [new Uint8Array(0), new TextEncoder().encode('hello'), rsa]) {
      await expect(verifySignatures(rsa, { trusted: [root, bytes] })).rejects.toMatchObject({
        code: 'INVALID_ARGUMENT',
        message: 'trusted[1] is not a DER or PEM certificate.',
      });
    }
  });
});

describe('what cannot be checked', () => {
  it.each([
    ['sha1.pdf', 'UNSUPPORTED_ALGORITHM'],
    ['weak-key.pdf', 'UNSUPPORTED_ALGORITHM'],
    ['timestamp.pdf', 'UNSUPPORTED_FORMAT'],
    ['no-certificate.pdf', 'NO_SIGNER_CERTIFICATE'],
  ])('%s is unknown, never valid', async (name, problem) => {
    expect(await verifyOne(name)).toMatchObject({
      status: 'unknown',
      intact: false,
      problems: [problem],
    });
  });
});

describe('options', () => {
  it('stops when aborted', async () => {
    await expect(verifySignatures(rsa, { signal: AbortSignal.abort() })).rejects.toMatchObject({
      code: 'ABORTED',
    });
  });

  it('reports progress up to 100', async () => {
    const onProgress = vi.fn();
    await verifySignatures(rsa, { onProgress });
    expect(onProgress.mock.calls.at(-1)?.[0]).toMatchObject({ percent: 100 });
  });

  it('asks for the password of an encrypted file', async () => {
    use(securePlugin);
    const locked = await pdf(await samplePdf({ pages: 1 }))
      .protect({ userPassword: 'secret' })
      .save();
    await expect(verifySignatures(locked)).rejects.toMatchObject({ code: 'PASSWORD_REQUIRED' });
    expect(await verifySignatures(locked, { password: 'secret' })).toEqual([]);
  });
});

describe('a damaged list of pages', () => {
  it.each([
    ['/Pages 1 0 R', '/Pages 9 0 R'],
    ['/Kids', '/Kidz'],
    ['/Type /Pages', '/Type /Pagez'],
  ])('still proves the signature wrong: %s', async (from, to) => {
    const report = await verifyOne(patch(rsa, from, to));
    expect(report).toMatchObject({
      field: 'Signature1',
      intact: false,
      status: 'invalid',
      problems: ['DIGEST_MISMATCH'],
    });
    expect(report.page).toBeUndefined();
  });
});
