/**
 * `protect` and `unlock` through the public pipeline: AES-256 and AES-128 with permissions, the
 * encrypted corpus round-trip, and the rules that keep encryption from being lost or bypassed.
 */
import { PDFDict, PDFDocument, PDFName, PDFNumber } from '@cantoo/pdf-lib';
import { isPdfBastionError, type PdfBastionError, pdf, runRecipe, use } from '@pdfbastion/core';
import { corpusUrl, samplePdf } from '@pdfbastion/test-utils';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { shutdownWorkerPool } from '../../core/src/runtime/run.ts';
import { securePlugin } from './index.ts';

// Node only: a variable keeps the browser type check from resolving the module.
const fsModule = 'node:fs/promises';
const { readFile } = (await import(fsModule)) as {
  readFile: (url: URL) => Promise<Uint8Array>;
};

beforeAll(() => {
  use(securePlugin);
});

afterAll(async () => {
  await shutdownWorkerPool();
});

async function rejection(promise: Promise<unknown>): Promise<PdfBastionError> {
  try {
    await promise;
  } catch (error) {
    if (isPdfBastionError(error)) return error;
    throw error;
  }
  throw new Error('Expected a rejection');
}

const corpus = (name: string): Promise<Uint8Array> => readFile(corpusUrl(name));

/** The `/P` permission bits of an encrypted file (ISO 32000-1 table 22). */
async function permissionBits(bytes: Uint8Array): Promise<number> {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
  const encrypt = doc.context.lookup(doc.context.trailerInfo.Encrypt);
  if (!(encrypt instanceof PDFDict)) throw new Error('not encrypted');
  const p = encrypt.get(PDFName.of('P'));
  if (!(p instanceof PDFNumber)) throw new Error('no /P');
  return p.asNumber();
}

describe('protect', () => {
  it('encrypts with AES-256 and a user password by default', async () => {
    const out = await pdf(await samplePdf({ pages: 2 }))
      .protect({ userPassword: 'secret' })
      .save();
    expect((await rejection(pdf(out).info())).code).toBe('PASSWORD_REQUIRED');
    expect((await rejection(pdf(out, { password: 'nope' }).info())).code).toBe('WRONG_PASSWORD');
    const info = await pdf(out, { password: 'secret' }).info();
    expect(info.pages).toHaveLength(2);
    expect(info.encryption).toEqual({ algorithm: 'aes-256', hasUserPassword: true });
  });

  it('encrypts with AES-128 on request', async () => {
    const out = await pdf(await samplePdf())
      .protect({ userPassword: 'secret', algorithm: 'aes-128' })
      .save();
    const info = await pdf(out, { password: 'secret' }).info();
    expect(info.encryption?.algorithm).toBe('aes-128');
  });

  it('writes the permissions, with an owner password that unlocks everything', async () => {
    const out = await pdf(await samplePdf())
      .protect({
        ownerPassword: 'owner',
        permissions: { copy: false, print: 'low-resolution', modify: false },
      })
      .save();
    // No user password: anyone can open it, with the restrictions.
    expect((await pdf(out).info()).encryption?.hasUserPassword).toBe(false);
    const bits = await permissionBits(out);
    expect(bits & 4).toBe(4); // print
    expect(bits & 2048).toBe(0); // high-resolution print
    expect(bits & 8).toBe(0); // modify
    expect(bits & 16).toBe(0); // copy
    expect(bits & 32).toBe(32); // annotate
    expect(await pdf(out, { password: 'owner' }).unlock().save()).toBeInstanceOf(Uint8Array);
  });

  it('runs with steps on the same engine, before or after it', async () => {
    const out = await pdf(await samplePdf({ pages: 3 }))
      .protect({ userPassword: 'secret' })
      .removePages([2])
      .save();
    expect((await pdf(out, { password: 'secret' }).info()).pages).toHaveLength(2);
  });

  it('resolves passwords given as secrets', async () => {
    const input = await samplePdf();
    const recipe = pdf(input)
      .protect({ userPassword: { $secret: 'pw' } })
      .toRecipe();
    const result = await runRecipe(recipe, {
      inputs: { 'input-1': input },
      secrets: { pw: 'from-vault' },
    });
    if (result.kind !== 'pdf') throw new Error('expected a PDF');
    expect((await pdf(result.bytes, { password: 'from-vault' }).info()).encryption).not.toBeNull();
  });

  it('refuses arguments that protect nothing or cannot be enforced', async () => {
    const input = await samplePdf();
    const save = (options: Parameters<ReturnType<typeof pdf>['protect']>[0]): Promise<unknown> =>
      pdf(input).protect(options).save();
    expect((await rejection(save({}))).code).toBe('INVALID_ARGUMENT');
    expect((await rejection(save({ userPassword: 'same', ownerPassword: 'same' }))).code).toBe(
      'INVALID_ARGUMENT',
    );
    expect((await rejection(save({ userPassword: 'clé€', algorithm: 'aes-128' }))).code).toBe(
      'INVALID_ARGUMENT',
    );
  });

  it('must reach the saved PDF', async () => {
    const input = await samplePdf();
    const code = async (promise: Promise<unknown>): Promise<string> =>
      (await rejection(promise)).code;
    expect(await code(pdf(input).protect({ userPassword: 'a' }).toImages())).toBe(
      'INVALID_ARGUMENT',
    );
    expect(await code(pdf(input).protect({ userPassword: 'a' }).toText())).toBe('INVALID_ARGUMENT');
    expect(
      await code(pdf(input).protect({ userPassword: 'a' }).split({ every: 1 }).saveAll()),
    ).toBe('INVALID_ARGUMENT');
    expect(await code(pdf(input).protect({ userPassword: 'a' }).repair().save())).toBe(
      'INVALID_ARGUMENT',
    );
    expect(await code(pdf(input).protect({ userPassword: 'a' }).unlock().save())).toBe(
      'INVALID_ARGUMENT',
    );
    expect(await code(pdf(input).protect({ userPassword: 'a' }).save({ incremental: true }))).toBe(
      'INVALID_ARGUMENT',
    );
  });
});

describe('unlock', () => {
  for (const [file, algorithm] of [
    ['encrypted-aes256.pdf', 'aes-256'],
    ['encrypted-aes128.pdf', 'aes-128'],
    ['encrypted-rc4.pdf', 'rc4-128'],
  ] as const) {
    it(`round-trips ${file}: unlock, then protect with a new password`, async () => {
      const input = await corpus(file);
      expect((await pdf(input, { password: 'user' }).info()).encryption?.algorithm).toBe(algorithm);
      const open = await pdf(input, { password: 'user' }).unlock().save();
      const info = await pdf(open).info();
      expect(info.encryption).toBeNull();
      expect(info.pages).toHaveLength(2);

      const again = await pdf(open).protect({ userPassword: 'new' }).save();
      expect((await rejection(pdf(again, { password: 'user' }).info())).code).toBe(
        'WRONG_PASSWORD',
      );
      expect((await pdf(again, { password: 'new' }).info()).encryption?.algorithm).toBe('aes-256');

      // In one go: the old password opens the input, the new one protects the result.
      const direct = await pdf(input, { password: 'owner' })
        .protect({ userPassword: 'new' })
        .save();
      expect((await pdf(direct, { password: 'new' }).info()).pages).toHaveLength(2);
    });
  }

  it('runs on the engine that holds the document', async () => {
    const input = await corpus('encrypted-aes256.pdf');
    for (const pipeline of [
      pdf(input, { password: 'user' }).unlock().repair(),
      pdf(input, { password: 'user' }).repair().unlock(),
      pdf(input, { password: 'user' }).unlock(),
    ]) {
      const out = await pipeline.save();
      expect((await pdf(out).info()).encryption).toBeNull();
    }
  });

  it('needs the owner password when the file opens without one', async () => {
    const input = await corpus('owner-restricted.pdf');
    expect((await pdf(input).info()).encryption?.hasUserPassword).toBe(false);
    expect((await rejection(pdf(input).unlock().save())).code).toBe('PASSWORD_REQUIRED');
    expect((await rejection(pdf(input, { password: '' }).unlock().save())).code).toBe(
      'PASSWORD_REQUIRED',
    );
    expect((await rejection(pdf(input).protect({ userPassword: 'mine' }).save())).code).toBe(
      'PASSWORD_REQUIRED',
    );
    expect((await rejection(pdf(input, { password: 'guess' }).unlock().save())).code).toBe(
      'WRONG_PASSWORD',
    );
    const out = await pdf(input, { password: 'owner' }).unlock().save();
    expect((await pdf(out).info()).encryption).toBeNull();
  });

  it('is asked of merged files too, which lose their restrictions', async () => {
    const annex = await corpus('owner-restricted.pdf');
    const first = await samplePdf({ pages: 1 });
    for (const source of [annex, { input: annex, password: '' }]) {
      const error = await rejection(pdf(first).merge([source]).save());
      expect(error.code).toBe('PASSWORD_REQUIRED');
      expect(error.message).toContain('"input-2" is protected by an owner password');
      expect(error.details).toMatchObject({ input: 'input-2' });
    }
    expect(
      (
        await rejection(
          pdf(first)
            .merge([{ input: annex, password: 'guess' }])
            .save(),
        )
      ).code,
    ).toBe('WRONG_PASSWORD');

    const warnings: string[] = [];
    const onWarning = ({ code }: { code: string }): void => {
      warnings.push(code);
    };
    const out = await pdf(first)
      .merge([{ input: annex, password: 'owner' }])
      .save({ onWarning });
    expect(await pdf(out).info()).toMatchObject({ pageCount: 2, encryption: null });
    expect(warnings).toEqual(['ENCRYPTION_REMOVED']);

    // A file with a user password opens with either of its passwords, as for unlock().
    const locked = await corpus('encrypted-aes256.pdf');
    for (const password of ['user', 'owner']) {
      const merged = await pdf(first)
        .merge([{ input: locked, password }])
        .save();
      expect((await pdf(merged).info()).pageCount).toBe(3);
    }
  });

  it('is never implied', async () => {
    const input = await corpus('encrypted-aes256.pdf');
    expect(
      (await rejection(pdf(input, { password: 'user' }).rotate({ degrees: 90 }).save())).code,
    ).toBe('ENCRYPTION_CHOICE_REQUIRED');
  });
});
