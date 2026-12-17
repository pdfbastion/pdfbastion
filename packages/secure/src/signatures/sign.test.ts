/**
 * `addSignature()` with the `.p12` files of `test-corpus/signers/`, written by LibreSSL. Signed
 * files are checked by `verifySignatures()` and, where there is one, by the `openssl` command.
 */
import type { PDFRef } from '@cantoo/pdf-lib';
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber } from '@cantoo/pdf-lib';
import {
  configure,
  isPdfBastionError,
  openDocument,
  pdf,
  type PdfBastionError,
  type Progress,
  type Rect,
} from '@pdfbastion/core';
import { samplePdf } from '@pdfbastion/test-utils';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import {
  addSignature,
  type AddSignatureOptions,
  type ExternalSigner,
  verifySignatures,
} from '../index.ts';
import { readKeyFile } from './pkcs12.ts';

// This package has no Node typings: the few Node APIs used here are typed by hand.
const [fsModule, childModule, osModule] = ['node:fs', 'node:child_process', 'node:os'];
const fs = (await import(/* @vite-ignore */ fsModule)) as {
  readFileSync(path: URL): Uint8Array;
  writeFileSync(path: string, data: Uint8Array): void;
  mkdtempSync(prefix: string): string;
  rmSync(path: string, options: { recursive: boolean }): void;
};
const child = (await import(/* @vite-ignore */ childModule)) as {
  spawnSync(command: string, args: string[]): { status: number | null; stderr: Uint8Array };
};
const os = (await import(/* @vite-ignore */ osModule)) as { tmpdir(): string };

const CORPUS = new URL('../../../../test-corpus/', import.meta.url);
const corpus = (name: string): Uint8Array<ArrayBuffer> =>
  new Uint8Array(fs.readFileSync(new URL(name, CORPUS)));
const p12 = (name: string, password = 'secret') => ({
  p12: corpus(`signers/${name}.p12`),
  password,
});
const root = corpus('signers/root.pem');

const textOf = (bytes: Uint8Array): string =>
  Array.from(bytes, (byte) => String.fromCharCode(byte)).join('');

async function rejection(promise: Promise<unknown>): Promise<PdfBastionError> {
  try {
    await promise;
  } catch (error) {
    if (isPdfBastionError(error)) return error;
    throw error;
  }
  throw new Error('Expected a rejection');
}

let file: Uint8Array;

beforeAll(async () => {
  configure({ workers: { enabled: false } });
  file = await samplePdf({ pages: 2 });
});
afterAll(() => {
  configure({ workers: { enabled: true } });
});
afterEach(() => {
  vi.useRealTimers();
});

/** The CMS signature and what it covers, checked by OpenSSL up to the root. */
function opensslAccepts(signed: Uint8Array): boolean {
  const range = /\/ByteRange \[ ?0 (\d+) (\d+) (\d+)/.exec(textOf(signed));
  const [start = 0, end = 0] = (range ?? []).slice(1).map(Number);
  const hex = textOf(signed.subarray(start + 1, end - 1));
  const directory = fs.mkdtempSync(`${os.tmpdir()}/pdfbastion-sign-`);
  const path = (name: string): string => `${directory}/${name}`;
  try {
    const pairs = hex.match(/../g) ?? [];
    fs.writeFileSync(
      path('signature'),
      Uint8Array.from(pairs, (pair) => Number.parseInt(pair, 16)),
    );
    const covered = new Uint8Array(start + signed.length - end);
    covered.set(signed.subarray(0, start));
    covered.set(signed.subarray(end), start);
    fs.writeFileSync(path('content'), covered);
    fs.writeFileSync(path('root'), root);
    const { status } = child.spawnSync('openssl', [
      'cms', '-verify', '-binary', '-inform', 'DER', '-in', path('signature'),
      '-content', path('content'), '-CAfile', path('root'), '-purpose', 'any', '-out', path('out'),
    ]); // prettier-ignore
    return status === 0;
  } finally {
    fs.rmSync(directory, { recursive: true });
  }
}
const hasOpenssl = child.spawnSync('openssl', ['version']).status === 0;

describe('signers', () => {
  it.each([
    ['rsa', 'CN=Ann Smith, O=Société Exemple, C=FR'],
    ['rsa-old', 'CN=Ann Smith, O=Société Exemple, C=FR'],
    ['rsa-old-128', 'CN=Ann Smith, O=Société Exemple, C=FR'],
    ['p256', 'CN=Bob P-256'],
    ['p384', 'CN=Chloe P-384'],
    ['p521', 'CN=Dan P-521'],
  ])('signs with %s.p12', async (name, subject) => {
    const signed = await addSignature(file, { signer: p12(name) });
    const reports = await verifySignatures(signed, { trusted: [root] });
    expect(reports).toMatchObject([
      {
        field: 'Signature1',
        page: 1,
        subFilter: 'ETSI.CAdES.detached',
        signer: { subject },
        intact: true,
        coversWholeFile: true,
        trusted: true,
        status: 'valid',
        problems: [],
      },
    ]);
    // The original is kept, byte for byte.
    expect(signed.subarray(0, file.length)).toEqual(file);
    if (hasOpenssl) expect(opensslAccepts(signed)).toBe(true);
  });

  it.each([
    ['no-password', ''],
    ['accents', 'clé secrète €'],
  ])('opens %s.p12', async (name, password) => {
    const signed = await addSignature(file, { signer: p12(name, password) });
    expect(await verifySignatures(signed)).toMatchObject([{ status: 'valid' }]);
  });

  it.each([
    ['a wrong password', 'rsa', 'nope', 'WRONG_PASSWORD', 'not the right one'],
    ['a wrong password, old ciphers', 'rsa-old', 'nope', 'WRONG_PASSWORD', 'not the right one'],
    ['an empty password', 'rsa', '', 'WRONG_PASSWORD', 'not the right one'],
    ['a cipher that is not supported', 'rc4', 'secret', 'UNSUPPORTED_FEATURE', 'AES-256'],
    ['a curve that is not supported', 'k256', 'secret', 'UNSUPPORTED_FEATURE', 'P-256'],
    ['a key that is too short', 'weak', 'secret', 'INVALID_ARGUMENT', 'too weak'],
    ['a certificate not for signing', 'encryption', 'secret', 'INVALID_ARGUMENT', 'not allow'],
  ])('refuses %s', async (_, name, password, code, message) => {
    const error = await rejection(addSignature(file, { signer: p12(name, password) }));
    expect(error.code).toBe(code);
    expect(error.message).toContain(message);
  });

  it('refuses what is not a .p12 file, or is damaged', async () => {
    const whole = corpus('signers/rsa.p12');
    for (const bytes of [file, new Uint8Array(0), whole.slice(0, 900), root]) {
      const error = await rejection(
        addSignature(file, { signer: { p12: bytes, password: 'secret' } }),
      );
      expect(error.code).toBe('INVALID_ARGUMENT');
    }
    // One byte changed at a time: always an error of the library.
    for (let at = 0; at < whole.length; at += 97) {
      const changed = whole.slice();
      changed[at] = (changed[at] ?? 0) ^ 0xff;
      await readKeyFile(changed, 'secret').then(
        () => undefined,
        (error: unknown) => {
          expect(isPdfBastionError(error)).toBe(true);
        },
      );
    }
  });

  it('refuses a certificate out of its dates', async () => {
    for (const [date, message] of [
      ['2099-01-01', 'expired on'],
      ['2001-01-01', 'is not valid before'],
    ] as const) {
      vi.useFakeTimers({ now: new Date(date), toFake: ['Date'] });
      const error = await rejection(addSignature(file, { signer: p12('rsa') }));
      expect(error.code).toBe('INVALID_ARGUMENT');
      expect(error.message).toContain(message);
    }
  });

  it('never puts the password in an error', async () => {
    const error = await rejection(addSignature(file, { signer: p12('rsa', 'hunter2') }));
    expect(JSON.stringify([error.message, error.details, String(error.cause)])).not.toContain(
      'hunter2',
    );
  });
});

describe('external signers', () => {
  /** A signer whose key is only seen by its function, as with a card or a service. */
  async function external(name: 'rsa' | 'p256'): Promise<ExternalSigner & { seen: string[] }> {
    const { keys } = await readKeyFile(corpus(`signers/${name}.p12`), 'secret');
    const parameters =
      name === 'rsa'
        ? { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }
        : { name: 'ECDSA', namedCurve: 'P-256', hash: 'SHA-256' };
    const { subtle } = globalThis.crypto;
    const key = await subtle.importKey(
      'pkcs8',
      keys[0] as Uint8Array<ArrayBuffer>,
      parameters,
      false,
      ['sign'],
    );
    const seen: string[] = [];
    return {
      certificates: [corpus(`signers/${name}.pem`)],
      sign: (data, algorithm) => {
        seen.push(algorithm);
        return subtle.sign(parameters, key, data);
      },
      seen,
    };
  }

  it.each([
    ['rsa', 'RSA-SHA256'],
    ['p256', 'ECDSA-SHA256'],
  ] as const)('signs with a function, %s', async (name, algorithm) => {
    const { seen, ...signer } = await external(name);
    const signed = await addSignature(file, { signer });
    expect(seen).toEqual([algorithm]);
    expect(await verifySignatures(signed, { trusted: [root] })).toMatchObject([
      { status: 'valid', trusted: true },
    ]);
  });

  it('takes an ECDSA value in DER too', async () => {
    const { certificates, sign } = await external('p256');
    const derOf = (raw: Uint8Array): Uint8Array => {
      const number = (bytes: Uint8Array): number[] => {
        let start = 0;
        while (start < 31 && bytes[start] === 0) start += 1;
        const digits = [...bytes.subarray(start)];
        const value = (digits[0] ?? 0) > 127 ? [0, ...digits] : digits;
        return [2, value.length, ...value];
      };
      const body = [...number(raw.subarray(0, 32)), ...number(raw.subarray(32))];
      return Uint8Array.of(0x30, body.length, ...body);
    };
    for (let i = 0; i < 20; i += 1) {
      const signed = await addSignature(file, {
        signer: {
          certificates,
          sign: async (data, algorithm) => derOf(new Uint8Array(await sign(data, algorithm))),
        },
      });
      expect(await verifySignatures(signed)).toMatchObject([{ status: 'valid' }]);
    }
  });

  it('never gives a file with a wrong signature', async () => {
    const { certificates, sign } = await external('rsa');
    const other = await external('p256');
    const cancelled = new Error('Cancelled on the card');
    const wrong: [ExternalSigner, string][] = [
      [{ certificates, sign: () => Promise.resolve(new Uint8Array(256)) }, 'not made with the key'],
      [{ certificates: other.certificates, sign }, 'not made with the key'],
      [{ certificates, sign: () => Promise.reject(cancelled) }, 'signer.sign() failed'],
      [{ certificates, sign: () => Promise.resolve('x' as never) }, 'must give the bytes'],
    ];
    for (const [signer, message] of wrong) {
      const error = await rejection(addSignature(file, { signer }));
      expect(error.code).toBe('SIGNER_FAILED');
      expect(error.message).toContain(message);
    }
    const error = await rejection(addSignature(file, { signer: wrong[2]?.[0] as ExternalSigner }));
    expect(error.cause).toBe(cancelled);
  });

  it.each<[string, unknown, string]>([
    ['nothing', undefined, 'give a signer'],
    ['an empty object', {}, 'give a signer'],
    ['no certificate', { certificates: [], sign: () => undefined }, 'is empty'],
    ['a wrong certificate', { certificates: [root.slice(0, 40)], sign: () => undefined }, '[0]'],
    ['no password', { p12: root }, 'must be a string'],
    ['an unknown option', { p12: root, password: '', pasword: '' }, '"pasword"'],
  ])('refuses %s as a signer', async (_, signer, message) => {
    const error = await rejection(addSignature(file, { signer: signer as ExternalSigner }));
    expect(error.code).toBe('INVALID_ARGUMENT');
    expect(error.message).toContain(message);
  });
});

describe('the signed document', () => {
  const signer = p12('p256');
  const sign = (
    input: Uint8Array,
    options: Omit<AddSignatureOptions, 'signer'> = {},
  ): Promise<Uint8Array> => addSignature(input, { signer, ...options });

  it('says why and where, in any script', async () => {
    const signed = await sign(file, { reason: 'أوافق على العقد', location: 'Alger' });
    const [report] = await verifySignatures(signed);
    expect(report?.reason).toBe('أوافق على العقد');
    expect(Math.abs((report?.signedAt?.getTime() ?? 0) - Date.now())).toBeLessThan(60_000);
  });

  it('keeps the signatures the file already has', async () => {
    const second = await sign(await addSignature(file, { signer: p12('rsa') }));
    expect(await verifySignatures(second, { trusted: [root] })).toMatchObject([
      { field: 'Signature1', intact: true, trusted: true, problems: ['CHANGED_AFTER_SIGNING'] },
      { field: 'Signature2', status: 'valid', trusted: true },
    ]);
    // Also those of other tools.
    const other = await sign(corpus('signed/rsa.pdf'));
    const reports = await verifySignatures(other);
    expect(reports.map(({ intact }) => intact)).toEqual([true, true]);
    expect(reports.at(-1)?.status).toBe('valid');
  });

  it('changes nothing of the page but its list of annotations', async () => {
    // Adobe Acrobat calls an earlier signature invalid when a later one touches the content.
    const entries = async (bytes: Uint8Array): Promise<string[]> => {
      const page = (await PDFDocument.load(bytes)).getPage(0).node;
      return page
        .entries()
        .filter(([key]) => key !== PDFName.of('Annots'))
        .map(([key, value]) => `${key.toString()} ${value.toString()}`);
    };
    const appearance = {
      signature: { text: 'Bob' },
      page: 1,
      area: { x: 60, y: 80, width: 200, height: 50 },
    };
    for (const input of [file, await pdf(file).save(), corpus('form-fields.pdf')]) {
      const before = await entries(input);
      const first = await sign(input, { appearance });
      expect(await entries(first)).toEqual(before);
      expect(await entries(await sign(first))).toEqual(before);
    }
  });

  it('shows a change made after signing', async () => {
    const signed = await sign(file);
    const changed = signed.slice();
    changed[20] = (changed[20] ?? 0) ^ 1;
    expect(await verifySignatures(changed)).toMatchObject([
      { status: 'invalid', problems: ['DIGEST_MISMATCH'] },
    ]);
    const added = await pdf(signed)
      .addText({ text: 'More', at: { x: 10, y: 10 } })
      .save({ incremental: true });
    expect(await verifySignatures(added)).toMatchObject([
      { intact: true, problems: ['CHANGED_AFTER_SIGNING'] },
    ]);
  });

  const AREA: Rect = { x: 60, y: 80, width: 200, height: 50 };

  async function inkBox(bytes: Uint8Array, page: number): Promise<Rect | undefined> {
    const before = await pdf(file).toImages({ pages: [page], dpi: 72 });
    const after = await pdf(bytes).toImages({ pages: [page], dpi: 72 });
    if (textOf(before[0]?.bytes ?? file) === textOf(after[0]?.bytes ?? file)) return undefined;
    await using doc = await openDocument(bytes);
    return (await doc.formFields()).find((field) => field.page === page)?.area;
  }

  it('draws a new field where asked, and nothing without an appearance', async () => {
    const drawn = await sign(file, {
      appearance: { signature: { text: 'Bob' }, page: 2, area: AREA },
    });
    expect(await verifySignatures(drawn)).toMatchObject([{ page: 2, status: 'valid' }]);
    expect(await inkBox(drawn, 2)).toEqual(AREA);
    expect(await inkBox(await sign(file), 1)).toBeUndefined();
  });

  it('places a new field on turned pages', async () => {
    for (const degrees of [90, 180, 270] as const) {
      const turned = await pdf(file).rotate({ degrees }).save();
      const signed = await sign(turned, {
        appearance: { signature: { text: 'Bob' }, page: 1, area: AREA },
      });
      await using doc = await openDocument(signed);
      const [field] = await doc.formFields();
      expect(field?.area?.x).toBeCloseTo(AREA.x, 2);
      expect(field?.area?.width).toBeCloseTo(AREA.width, 2);
    }
  });

  async function withField(type: 'Sig' | 'Tx', area?: Rect): Promise<Uint8Array> {
    const doc = await PDFDocument.load(file);
    const field = doc.getForm().createTextField('client.signature');
    const { x, y, width, height } = area ?? AREA;
    field.addToPage(doc.getPage(1), { x, y, width, height, borderWidth: 0 });
    if (type === 'Sig') {
      field.acroField.dict.set(PDFName.of('FT'), PDFName.of('Sig'));
      field.acroField.dict.delete(PDFName.of('DA'));
    }
    return doc.save();
  }

  it('signs an empty field of the document', async () => {
    const input = await withField('Sig');
    for (const look of [undefined, { signature: { text: 'Bob' } }]) {
      const signed = await sign(input, {
        field: 'client.signature',
        ...(look ? { appearance: look } : {}),
      });
      expect(await verifySignatures(signed)).toMatchObject([
        { field: 'client.signature', page: 2, status: 'valid' },
      ]);
      const again = await rejection(sign(signed, { field: 'client.signature' }));
      expect(again.message).toContain('already signed');
    }
  });

  it('names a new field', async () => {
    const signed = await sign(file, { field: 'director' });
    expect(await verifySignatures(signed)).toMatchObject([{ field: 'director' }]);
  });

  it.each<[string, Omit<AddSignatureOptions, 'signer'>, string, string]>([
    ['a name that is a group', { field: 'client' }, 'FORM_FIELD_EXISTS', 'cannot be added'],
    [
      'a place for a field that has one',
      { field: 'client.signature', appearance: { signature: { text: 'B' }, page: 1 } },
      'INVALID_ARGUMENT',
      'already has a place',
    ],
    [
      'a new field drawn nowhere',
      { appearance: { signature: { text: 'B' } } },
      'INVALID_ARGUMENT',
      'needs a page and an area',
    ],
    [
      'a page that does not exist',
      { appearance: { signature: { text: 'B' }, page: 9, area: AREA } },
      'PAGE_OUT_OF_RANGE',
      '9',
    ],
    [
      'a character the font lacks',
      { appearance: { signature: { text: 'Ω' }, page: 1, area: AREA } },
      'INVALID_ARGUMENT',
      'addSignature appearance',
    ],
    ['an unknown option', { raison: 'x' } as never, 'INVALID_ARGUMENT', '"raison"'],
    ['an empty reason', { reason: '' }, 'INVALID_ARGUMENT', '"reason"'],
  ])('refuses %s', async (_, options, code, message) => {
    const error = await rejection(sign(await withField('Sig'), options));
    expect(error.code).toBe(code);
    expect(error.message).toContain(message);
  });

  it('refuses a field of another type', async () => {
    const error = await rejection(sign(await withField('Tx'), { field: 'client.signature' }));
    expect(error.code).toBe('FORM_FIELD_EXISTS');
    expect(error.message).toContain('not a signature field');
  });

  it('refuses an encrypted file', async () => {
    const error = await rejection(sign(corpus('encrypted-aes256.pdf')));
    expect(error.code).toBe('UNSUPPORTED_FEATURE');
    expect(error.message).toContain('unlock()');
  });

  it('refuses a certified document that allows no change', async () => {
    const certified = async (level: number): Promise<Uint8Array> => {
      const doc = await PDFDocument.load(await addSignature(file, { signer }), {
        forIncrementalUpdate: true,
        updateMetadata: false,
      });
      const { context, catalog } = doc;
      const value = doc.getForm().getFields()[0]?.acroField.dict.get(PDFName.of('V')) as PDFRef;
      const parameters = context.obj({ Type: 'TransformParams', V: '1.2' });
      parameters.set(PDFName.of('P'), PDFNumber.of(level));
      const reference = context.obj({ TransformMethod: 'DocMDP' });
      reference.set(PDFName.of('TransformParams'), parameters);
      const list = PDFArray.withContext(context);
      list.push(reference);
      context.lookup(value, PDFDict).set(PDFName.of('Reference'), list);
      catalog.set(PDFName.of('Perms'), context.obj({ DocMDP: value }));
      return doc.save();
    };
    const error = await rejection(sign(await certified(1)));
    expect(error.code).toBe('UNSUPPORTED_FEATURE');
    expect(error.message).toContain('allows no change');
    await expect(sign(await certified(2))).resolves.toBeInstanceOf(Uint8Array);
  });

  it('signs every kind of file of the corpus', async () => {
    for (const name of [
      'bookmarks',
      'form-fields',
      'form',
      'javascript',
      'many-pages',
      'mixed-sizes',
      'rotated',
      'redaction',
      'sensitive',
      'simple',
    ]) /* prettier-ignore */ {
      const input = corpus(`${name}.pdf`);
      const signed = await sign(input, { field: 'Approval' });
      const report = (await verifySignatures(signed)).find(({ field }) => field === 'Approval');
      expect([name, report?.status]).toEqual([name, 'valid']);
      const [before, after] = [await pdf(input).toText(), await pdf(signed).toText()];
      expect(after).toBe(before);
    }
  });

  it('signs a linearized file, and one with compressed objects', async () => {
    for (const input of [
      await pdf(file).save({ linearize: true }),
      await pdf(file).save(),
      await samplePdf({ pages: 1 }),
    ]) {
      expect(await verifySignatures(await sign(input))).toMatchObject([{ status: 'valid' }]);
    }
  });

  it('reports progress, and stops on request', async () => {
    const seen: Progress[] = [];
    await sign(file, { onProgress: (progress) => seen.push(progress) });
    expect(seen.at(0)?.percent).toBe(0);
    expect(seen.at(-1)?.percent).toBe(100);
    const error = await rejection(sign(file, { signal: AbortSignal.abort() }));
    expect(error.code).toBe('ABORTED');
  });

  it('keeps to the limits', async () => {
    configure({ limits: { maxPages: 1 } });
    try {
      expect((await rejection(sign(file))).code).toBe('LIMIT_EXCEEDED');
    } finally {
      configure({ limits: { maxPages: undefined } });
    }
  });
});
