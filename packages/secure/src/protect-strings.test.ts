/**
 * `protect()` leaves no text readable in the file, wherever the document holds it, and a reader
 * with the password gets every text back.
 */
import { PDFDict, PDFDocument, PDFHexString, PDFName, PDFRef, PDFString } from '@cantoo/pdf-lib';
import { pdf, use } from '@pdfbastion/core';
import { loadPdf } from '@pdfbastion/test-utils';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { shutdownWorkerPool } from '../../core/src/runtime/run.ts';
import { securePlugin } from './index.ts';

beforeAll(() => {
  use(securePlugin);
});

afterAll(async () => {
  await shutdownWorkerPool();
});

const name = (value: string): PDFName => PDFName.of(value);
const decode = (value: unknown): string => (value as PDFString | PDFHexString).decodeText();

/** Texts in every kind of object: catalog, page, stream, signature, changed object. */
async function secrets(): Promise<Uint8Array> {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const { context } = doc;
  const page = doc.addPage([200, 200]);
  const shared = context.obj({ Text: PDFString.of('SECRET-shared') });
  const note = (text: string): PDFDict =>
    context.obj({
      Type: 'Annot',
      Subtype: 'Text',
      Rect: [0, 0, 20, 20],
      Contents: PDFString.of(text),
      Private: shared,
    });
  const changed = PDFRef.of(90, 1);
  context.assign(changed, note('SECRET-changed'));
  const ordinary = context.register(note('SECRET-ordinary'));
  page.node.set(name('Annots'), context.obj([changed, note('SECRET-page'), ordinary]));
  const text = PDFRef.of(91, 2);
  context.assign(text, PDFString.of('SECRET-text'));
  page.node.set(name('Loose'), text);
  doc.catalog.set(name('Lang'), PDFHexString.fromText('SECRET-catalog'));
  doc.catalog.set(
    name('Stream'),
    context.register(context.stream('SECRET-data', { Label: PDFString.of('SECRET-stream') })),
  );
  doc.catalog.set(
    name('Signature'),
    context.register(
      context.obj({
        Type: 'Sig',
        Name: PDFString.of('SECRET-signer'),
        ByteRange: [0, 10, 20, 10],
        Contents: PDFHexString.of('abcdef'),
      }),
    ),
  );
  doc.setTitle('SECRET-title');
  return doc.save({ useObjectStreams: false });
}

describe('texts of a protected file', () => {
  it.each([
    { algorithm: 'aes-128', linearize: false },
    { algorithm: 'aes-256', linearize: false },
    { algorithm: 'aes-128', linearize: true },
    { algorithm: 'aes-256', linearize: true },
  ] as const)('are all encrypted: $algorithm, linearize $linearize', async (options) => {
    const { algorithm, linearize } = options;
    const out = await pdf(await secrets())
      .protect({ userPassword: 'open', algorithm })
      .save({ linearize });
    const raw = new TextDecoder('latin1').decode(out);
    expect(raw.match(/SECRET-\w+/g)).toBeNull();
    expect(raw.toLowerCase()).not.toContain(
      PDFHexString.fromText('SECRET-catalog').asString().toLowerCase(),
    );

    const doc = await loadPdf(out, 'open');
    const { context, catalog } = doc;
    const page = doc.getPage(0).node;
    const notes = (page.Annots()?.asArray() ?? []).map((entry) => context.lookup(entry, PDFDict));
    expect(notes.map((entry) => decode(entry.get(name('Contents'))))).toEqual([
      'SECRET-changed',
      'SECRET-page',
      'SECRET-ordinary',
    ]);
    for (const entry of notes) {
      expect(decode(entry.lookup(name('Private'), PDFDict).get(name('Text')))).toBe(
        'SECRET-shared',
      );
    }
    expect(decode(page.lookup(name('Loose')))).toBe('SECRET-text');
    expect(decode(catalog.get(name('Lang')))).toBe('SECRET-catalog');
    const stream = catalog.lookup(name('Stream')) as unknown as { dict: PDFDict };
    expect(decode(stream.dict.get(name('Label')))).toBe('SECRET-stream');
    const signature = catalog.lookup(name('Signature'), PDFDict);
    expect(decode(signature.get(name('Name')))).toBe('SECRET-signer');
    expect(raw).toMatch(/abcdef/i);
  });

  it.each([false, true])('include the metadata, linearize %s', async (linearize) => {
    const out = await pdf(await secrets())
      .setMetadata({ author: 'SECRET-author' })
      .protect({ userPassword: 'open' })
      .save({ linearize });
    const expected = { title: 'SECRET-title', author: 'SECRET-author' };
    expect((await pdf(out, { password: 'open' }).info()).metadata).toMatchObject(expected);
    const unlocked = await pdf(out, { password: 'open' }).unlock().save();
    expect((await pdf(unlocked).info()).metadata).toMatchObject(expected);
  });
});
