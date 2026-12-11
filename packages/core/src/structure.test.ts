/**
 * Bookmarks and attachments through the public pipeline, read back with `openDocument`.
 */
import { samplePdf } from '@pdfbastion/test-utils';
import { afterAll, describe, expect, it } from 'vitest';

import { isPdfBastionError, openDocument, pdf, runRecipe } from './index.ts';
import { shutdownWorkerPool } from './runtime/run.ts';

afterAll(async () => {
  await shutdownWorkerPool();
});

async function code(promise: Promise<unknown>): Promise<string> {
  const error = await promise.then(
    () => undefined,
    (e: unknown) => e,
  );
  if (!isPdfBastionError(error)) throw new Error('Expected a PdfBastionError');
  return error.code;
}

const text = (value: string): Uint8Array => new TextEncoder().encode(value);

describe('setBookmarks', () => {
  it('replaces the outline with a nested tree', async () => {
    const input = await samplePdf({ pages: 4, bookmarks: [{ title: 'Old', page: 1 }] });
    const out = await pdf(input)
      .setBookmarks([
        { title: 'Introduction', page: 1 },
        {
          title: 'Chapitre 1 — été',
          page: 2,
          children: [
            { title: '1.1', page: 3 },
            { title: '1.2', page: 4, children: [{ title: '1.2.1', page: 4 }] },
          ],
        },
      ])
      .save();
    await using doc = await openDocument(out);
    expect(await doc.bookmarks()).toEqual([
      { title: 'Introduction', page: 1, children: [] },
      {
        title: 'Chapitre 1 — été',
        page: 2,
        children: [
          { title: '1.1', page: 3, children: [] },
          { title: '1.2', page: 4, children: [{ title: '1.2.1', page: 4, children: [] }] },
        ],
      },
    ]);
  });

  it('removes the outline with an empty list', async () => {
    const input = await samplePdf({ pages: 2, bookmarks: [{ title: 'Old', page: 1 }] });
    await using doc = await openDocument(await pdf(input).setBookmarks([]).save());
    expect(await doc.bookmarks()).toEqual([]);
  });

  it('follows the pages of earlier steps and checks page numbers', async () => {
    const input = await samplePdf({ pages: 3 });
    expect(
      await code(
        pdf(input)
          .setBookmarks([{ title: 'x', page: 4 }])
          .save(),
      ),
    ).toBe('INVALID_ARGUMENT');
    const out = await pdf(input)
      .setBookmarks([{ title: 'Last', page: 3 }])
      .removePages([1])
      .save();
    await using doc = await openDocument(out);
    expect(await doc.bookmarks()).toEqual([{ title: 'Last', page: 2, children: [] }]);
  });
});

describe('attachments', () => {
  it('adds, replaces and removes files', async () => {
    const input = await samplePdf({ pages: 1 });
    const added = await pdf(input)
      .addAttachment({ file: text('one'), name: 'a.txt', mimeType: 'text/plain' })
      .addAttachment({ file: text('two'), name: 'b.csv', description: 'Data' })
      .addAttachment({ file: text('ONE'), name: 'a.txt', mimeType: 'text/plain' })
      .save();
    {
      await using doc = await openDocument(added);
      expect(await doc.attachments.list()).toEqual([
        { name: 'a.txt', size: 3 },
        { name: 'b.csv', size: 3 },
      ]);
      const a = await doc.attachments.get('a.txt');
      expect(new TextDecoder().decode(a.bytes)).toBe('ONE');
      expect(a.mimeType).toBe('text/plain');
    }
    expect((await pdf(added).info()).attachmentCount).toBe(2);

    const one = await pdf(added).removeAttachments(['b.csv']).save();
    expect((await pdf(one).info()).attachmentCount).toBe(1);
    const none = await pdf(added).removeAttachments().save();
    expect((await pdf(none).info()).attachmentCount).toBe(0);
    // The file data is gone too, not only its entry.
    expect(none.length).toBeLessThan(added.length);
  });

  it('refuses unknown names', async () => {
    const input = await samplePdf({ pages: 1 });
    expect(await code(pdf(input).removeAttachments(['missing.txt']).save())).toBe(
      'INVALID_ARGUMENT',
    );
  });

  it('keeps the attached file as a recipe input', async () => {
    const input = await samplePdf({ pages: 1 });
    const recipe = pdf(input)
      .addAttachment({ file: text('hello'), name: 'h.txt' })
      .toRecipe();
    expect(recipe.steps[0]?.args).toEqual({ file: { $input: 'input-2' }, name: 'h.txt' });
    const result = await runRecipe(recipe, {
      inputs: { 'input-1': input, 'input-2': text('hello') },
    });
    if (result.kind !== 'pdf') throw new Error('expected a PDF');
    expect((await pdf(result.bytes).info()).attachmentCount).toBe(1);
  });
});
