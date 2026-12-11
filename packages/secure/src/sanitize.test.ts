/**
 * `sanitize` through the public pipeline (spec §9): no JavaScript, embedded files, XMP author or
 * hidden-layer content left anywhere in the file, and the visible content kept.
 */
import {
  decodePDFRawStream,
  PDFArray,
  type PDFContext,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFRawStream,
} from '@cantoo/pdf-lib';
import { isPdfBastionError, pdf, use } from '@pdfbastion/core';
import { corpusUrl, HIDDEN_LAYER_TEXT, loadPdf } from '@pdfbastion/test-utils';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { shutdownWorkerPool } from '../../core/src/runtime/run.ts';
import { securePlugin } from './index.ts';

// Node only: a variable keeps the browser type check from resolving the module.
const fsModule = 'node:fs/promises';
const { readFile } = (await import(fsModule)) as {
  readFile: (url: URL) => Promise<Uint8Array>;
};
import { cutHiddenContent, resourcesOf } from './layers.ts';

beforeAll(() => {
  use(securePlugin);
});

afterAll(async () => {
  await shutdownWorkerPool();
});

const sensitive = (): Promise<Uint8Array> => readFile(corpusUrl('sensitive.pdf'));
const hex = (text: string): string =>
  [...text].map((c) => c.charCodeAt(0).toString(16).padStart(2, '0')).join('');

/** Every stream of the file, decoded, and every other object, as text. */
async function everything(bytes: Uint8Array): Promise<string> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  const parts: string[] = [];
  for (const [, object] of doc.context.enumerateIndirectObjects()) {
    if (object instanceof PDFRawStream) {
      parts.push(String.fromCharCode(...decodePDFRawStream(object).decode()));
      parts.push(object.dict.toString());
    } else {
      parts.push(object.toString());
    }
  }
  parts.push(doc.context.trailerInfo.Info?.toString() ?? '');
  return parts.join('\n').toLowerCase();
}

function annotationTypes(doc: PDFDocument): string[] {
  const context: PDFContext = doc.context;
  const annots = context.lookup(doc.getPage(0).node.get(PDFName.of('Annots')));
  if (!(annots instanceof PDFArray)) return [];
  return annots.asArray().map((entry) => {
    const annot = context.lookup(entry);
    return annot instanceof PDFDict ? String(annot.get(PDFName.of('Subtype'))) : '?';
  });
}

describe('sanitize', () => {
  it('starts from a file that has everything to remove', async () => {
    const input = await sensitive();
    const info = await pdf(input).info();
    expect(info.hasJavaScript).toBe(true);
    expect(info.attachmentCount).toBe(1);
    expect(info.metadata.author).toBe('Jane Secret');
    const all = await everything(input);
    for (const text of HIDDEN_LAYER_TEXT) {
      expect(all.includes(text.toLowerCase()) || all.includes(hex(text))).toBe(true);
    }
  });

  it('removes JavaScript, embedded files, metadata, hidden layers, thumbnails and private data', async () => {
    const out = await pdf(await sensitive())
      .sanitize()
      .save({ keepJavaScript: true });
    const info = await pdf(out).info();
    expect(info.hasJavaScript).toBe(false);
    expect(info.attachmentCount).toBe(0);
    expect(info.metadata.author).toBeUndefined();
    expect(info.metadata.title).toBeUndefined();
    expect(info.metadata.modificationDate).toBeUndefined();

    const all = await everything(out);
    for (const secret of [
      'jane secret',
      'secret attachment',
      'annex attachment',
      'app.alert',
      '/ocproperties',
      '/embeddedfiles',
      '/metadata',
      '/thumb',
      '/pieceinfo',
      ...HIDDEN_LAYER_TEXT.map((t) => t.toLowerCase()),
      ...HIDDEN_LAYER_TEXT.map(hex),
    ]) {
      expect(all, secret).not.toContain(secret);
    }

    const doc = await loadPdf(out);
    expect(annotationTypes(doc)).toEqual(['/Link']);
    const text = await pdf(out).toText();
    expect(text).toContain('Visible text');
    expect(text).toContain('Visible layer text');
  });

  it('keeps links unless asked, and each part can be kept', async () => {
    const input = await sensitive();
    const noLinks = await loadPdf(await pdf(input).sanitize({ links: true }).save());
    expect(annotationTypes(noLinks)).toEqual([]);

    const kept = await pdf(input)
      .sanitize({ metadata: false, hiddenLayers: false, embeddedFiles: false })
      .save();
    const info = await pdf(kept).info();
    expect(info.metadata.author).toBe('Jane Secret');
    expect(info.attachmentCount).toBe(1);
    const all = await everything(kept);
    expect(all).toContain('/ocproperties');
    expect(all).not.toContain('/pieceinfo');
  });

  it('cannot be saved incrementally', async () => {
    const error = await pdf(await sensitive())
      .sanitize()
      .save({ incremental: true })
      .catch((e: unknown) => e);
    expect(isPdfBastionError(error, 'INVALID_RECIPE')).toBe(true);
  });
});

describe('cutHiddenContent', () => {
  const doc = PDFDocument.create();
  const run = async (content: string): Promise<string | undefined> => {
    const { context } = await doc;
    const hiddenLayer = context.obj({ Type: 'OCG' });
    const resources = context.obj({ Properties: { H: hiddenLayer, V: context.obj({}) } });
    const out = cutHiddenContent(
      new TextEncoder().encode(content),
      context,
      resourcesOf(context, resources),
      (oc) => context.lookup(oc) === hiddenLayer,
      () => undefined,
    );
    return out && new TextDecoder().decode(out).replace(/\s+/g, ' ').trim();
  };

  it('drops painting and keeps the graphics and text state', async () => {
    expect(
      await run(
        '/OC /H BDC 1 0 0 1 50 50 cm 1 0 0 rg 0 0 10 10 re f BT /F1 12 Tf (a) Tj [(b)] TJ (c) \' 1 2 (d) " ET EMC 0 0 5 5 re f',
      ),
    ).toBe('/OC /H BDC 1 0 0 1 50 50 cm 1 0 0 rg BT /F1 12 Tf T* 1 Tw 2 Tc T* ET EMC 0 0 5 5 re f');
  });

  it('keeps clipping paths without painting them', async () => {
    expect(await run('/OC /H BDC 0 0 10 10 re W f EMC')).toBe('/OC /H BDC 0 0 10 10 re W n EMC');
  });

  it('handles nesting and leaves visible sections alone', async () => {
    expect(await run('/OC /V BDC (a) Tj EMC')).toBeUndefined();
    expect(await run('/OC /H BDC /Span BMC (a) Tj EMC (b) Tj EMC (c) Tj')).toBe(
      '/OC /H BDC /Span BMC EMC EMC (c) Tj',
    );
  });
});
