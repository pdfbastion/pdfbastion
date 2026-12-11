/**
 * `save({ incremental: true })`: the input's bytes stay as they are, an existing signature's byte
 * range included, and every structure operation is written to the appended update.
 */
import { PDFDocument, PDFHexString, PDFName, PDFNumber, PDFString } from '@cantoo/pdf-lib';
import { loadPdf, samplePdf } from '@pdfbastion/test-utils';
import { afterAll, describe, expect, it } from 'vitest';

import { openDocument, pdf } from './index.ts';
import { shutdownWorkerPool } from './runtime/run.ts';

afterAll(async () => {
  await shutdownWorkerPool();
});

/**
 * A file with a signature field whose value covers the whole file but its `/Contents`, as a
 * signing tool writes it (the signature bytes themselves are a placeholder).
 */
async function signedPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.load(await samplePdf({ pages: 2 }), { updateMetadata: false });
  const context = doc.context;
  const placeholder = '0'.repeat(64);
  const signature = context.obj({
    Type: 'Sig',
    Filter: 'Adobe.PPKLite',
    SubFilter: 'adbe.pkcs7.detached',
    ByteRange: [0, 9999999999, 9999999999, 9999999999],
    Contents: PDFHexString.of(placeholder),
    M: PDFString.of('D:20260101000000Z'),
  });
  const signatureRef = context.register(signature);
  const page = doc.getPage(0);
  const widget = context.register(
    context.obj({
      Type: 'Annot',
      Subtype: 'Widget',
      FT: 'Sig',
      T: PDFString.of('Signature1'),
      V: signatureRef,
      Rect: [0, 0, 0, 0],
      F: 132,
      P: page.ref,
    }),
  );
  page.node.set(PDFName.of('Annots'), context.obj([widget]));
  doc.catalog.set(PDFName.of('AcroForm'), context.obj({ Fields: [widget], SigFlags: 3 }));
  const bytes = await doc.save({ useObjectStreams: false });
  // Fill in the byte range around /Contents, with the same width as the placeholder numbers.
  const text = new TextDecoder('latin1').decode(bytes);
  const contents = text.indexOf(`<${placeholder}>`);
  const after = contents + placeholder.length + 2;
  const range = [0, contents, after, bytes.length - after].map((n, i) =>
    String(n).padStart(i === 0 ? 1 : 10, '0'),
  );
  const fixed = text.replace(
    '/ByteRange [ 0 9999999999 9999999999 9999999999 ]',
    `/ByteRange [ ${range.join(' ')} ]`,
  );
  if (fixed === text) throw new Error('ByteRange placeholder not found');
  return Uint8Array.from(fixed, (c) => c.charCodeAt(0));
}

describe('incremental save', () => {
  it('keeps the signed bytes of an existing signature', async () => {
    const input = await signedPdf();
    expect((await pdf(input).info()).signatureCount).toBe(1);
    const out = await pdf(input)
      .setMetadata({ title: 'Updated' })
      .addText({ text: 'Approved', pages: [2], at: { x: 72, y: 72 } })
      .save({ incremental: true });
    expect(out.subarray(0, input.length)).toEqual(input);
    const info = await pdf(out).info();
    expect(info.signatureCount).toBe(1);
    expect(info.metadata.title).toBe('Updated');
  });

  it('writes bookmarks and attachments in the update', async () => {
    const input = await samplePdf({ pages: 3 });
    const out = await pdf(input)
      .setBookmarks([{ title: 'Two', page: 2 }])
      .addAttachment({ file: new TextEncoder().encode('data'), name: 'data.txt' })
      .save({ incremental: true });
    expect(out.subarray(0, input.length)).toEqual(input);
    await using doc = await openDocument(out);
    expect(await doc.bookmarks()).toEqual([{ title: 'Two', page: 2, children: [] }]);
    expect(await doc.attachments.list()).toEqual([{ name: 'data.txt', size: 4 }]);

    const removed = await pdf(out).removeAttachments().save({ incremental: true });
    expect(removed.subarray(0, out.length)).toEqual(out);
    expect((await pdf(removed).info()).attachmentCount).toBe(0);
  });

  it('updates the page count in the update', async () => {
    const input = await samplePdf({ pages: 3 });
    const out = await pdf(input).removePages([2]).save({ incremental: true });
    const doc = await loadPdf(out);
    expect(doc.getPageCount()).toBe(2);
    expect(doc.context.trailerInfo.Size).toBeInstanceOf(PDFNumber);
  });
});
