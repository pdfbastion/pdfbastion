/**
 * `save({ linearize: true })`: what the option accepts and what the file holds. That the order of
 * the file is right is checked with qpdf, in `spikes/engines/src/linearize.spike.test.ts`.
 */
import { PDFDict, PDFDocument, PDFHexString, PDFName, PDFRef, PDFString } from '@cantoo/pdf-lib';
import { loadPdf, pageLabels, samplePdf } from '@pdfbastion/test-utils';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { securePlugin } from '../../secure/src/index.ts';
import { isPdfBastionError, pdf, use } from './index.ts';
import { shutdownWorkerPool } from './runtime/run.ts';

beforeAll(() => {
  use(securePlugin);
});

afterAll(async () => {
  await shutdownWorkerPool();
});

const latin1 = (bytes: Uint8Array): string => new TextDecoder('latin1').decode(bytes);

describe('save({ linearize: true })', () => {
  it('puts the first page first, whatever its place in the source', async () => {
    const out = await pdf(await samplePdf({ pages: 4 }))
      .reorder([4, 1, 2, 3])
      .save({ linearize: true });
    const text = latin1(out);
    const [, length, page, end, pages] =
      /\/Linearized 1 \/L (\d+) .*\/O (\d+) \/E (\d+) +\/N (\d+)/.exec(text) ?? [];
    expect([Number(length), pages]).toEqual([out.length, '4']);
    expect(text.indexOf(`\n${page ?? ''} 0 obj`)).toBeLessThan(Number(end));
    expect(await pageLabels(out)).toEqual(await pageLabels(await pdf(out).save()));
  });

  it('gives the same bytes every time with deterministic', async () => {
    const run = async (): Promise<Uint8Array> =>
      pdf(await samplePdf({ pages: 3 })).save({ linearize: true, deterministic: true });
    expect(await run()).toEqual(await run());
  });

  it('cannot be combined with an incremental save', async () => {
    const error: unknown = await pdf(await samplePdf({ pages: 1 }))
      .save({ linearize: true, incremental: true })
      .catch((cause: unknown) => cause);
    expect(isPdfBastionError(error) && error.code).toBe('INVALID_ARGUMENT');
  });

  it('works after a step of another engine, and can be changed again', async () => {
    const repaired = await pdf(await samplePdf({ pages: 2 }))
      .repair()
      .save({ linearize: true });
    expect(latin1(repaired)).toContain('/Linearized 1');
    const updated = await pdf(repaired).setMetadata({ title: 'New' }).save({ incremental: true });
    expect((await pdf(updated).info()).metadata.title).toBe('New');
    expect(latin1(await pdf(repaired).save())).not.toContain('/Linearized');
  });

  it('applies to each part of a split, through a recipe', async () => {
    const { runRecipe } = await import('./index.ts');
    const recipe = pdf(await samplePdf({ pages: 2 }))
      .split({ every: 1 })
      .toRecipe();
    const result = await runRecipe(
      { ...recipe, output: { kind: 'pdfs', options: { linearize: true } } },
      { inputs: { [recipe.inputs[0]?.id ?? '']: await samplePdf({ pages: 2 }) } },
    );
    if (result.kind !== 'pdfs') throw new Error('Unexpected result');
    expect(result.files).toHaveLength(2);
    for (const file of result.files) expect(latin1(file.bytes)).toContain('/Linearized 1');
  });

  it.each(['aes-128', 'aes-256'] as const)('encrypts every text with %s', async (algorithm) => {
    const doc = await PDFDocument.create();
    const { context } = doc;
    const page = doc.addPage([200, 200]);
    const note = (text: string): PDFDict =>
      context.obj({
        Type: 'Annot',
        Subtype: 'Text',
        Rect: [0, 0, 20, 20],
        Contents: PDFString.of(text),
      });
    // As a file changed several times holds them: a generation other than 0.
    const changed = PDFRef.of(90, 1);
    context.assign(changed, note('SECRET-1'));
    page.node.set(PDFName.of('Annots'), context.obj([changed, note('SECRET-2')]));
    doc.catalog.set(PDFName.of('Lang'), PDFHexString.fromText('SECRET-3'));
    doc.setTitle('SECRET-4');
    const out = await pdf(await doc.save({ useObjectStreams: false }))
      .protect({ userPassword: 'open', algorithm })
      .save({ linearize: true });
    expect(latin1(out)).not.toContain('SECRET');
    expect(latin1(out)).not.toContain(PDFHexString.fromText('SECRET-3').asString());

    const opened = await loadPdf(out, 'open');
    const texts = (opened.getPage(0).node.Annots()?.asArray() ?? []).map((entry) =>
      (opened.context.lookup(entry, PDFDict).get(PDFName.of('Contents')) as PDFString).decodeText(),
    );
    expect(texts).toEqual(['SECRET-1', 'SECRET-2']);
    expect((opened.catalog.get(PDFName.of('Lang')) as PDFString).decodeText()).toBe('SECRET-3');
    expect(opened.getTitle()).toBe('SECRET-4');
  });
});
