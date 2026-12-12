/**
 * `save({ linearize: true })`, judged by qpdf: every file of the corpus, and documents built to
 * reach each section of a linearized file. qpdf must report nothing, not even a warning.
 */
import { readdir, readFile } from 'node:fs/promises';

import {
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFString,
  StandardFonts,
} from '@cantoo/pdf-lib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { pdf, use } from '../../../packages/core/src/index.ts';
import { shutdownWorkerPool } from '../../../packages/core/src/runtime/run.ts';
import { securePlugin } from '../../../packages/secure/src/index.ts';
import { qpdfWasmPathNode } from './node-assets.ts';
import { loadQpdf, type Qpdf } from './qpdf.ts';

const corpus = new URL('../../../test-corpus/', import.meta.url);
const files = (await readdir(corpus, { recursive: true })).filter((file) => file.endsWith('.pdf'));
/** Passwords of the encrypted files (see test-corpus/README.md). */
const PASSWORDS: Readonly<Record<string, string>> = {
  'encrypted-aes128.pdf': 'user',
  'encrypted-aes256.pdf': 'user',
  'encrypted-rc4.pdf': 'user',
  'owner-restricted.pdf': 'owner',
  'signed/encrypted.pdf': 'secret',
};

let qpdf: Qpdf;

beforeAll(async () => {
  use(securePlugin);
  qpdf = await loadQpdf(qpdfWasmPathNode);
});

afterAll(async () => {
  await shutdownWorkerPool();
});

/** What qpdf says of the file, when it is not that all is well. */
function complaints(bytes: Uint8Array, password?: string): string[] {
  const unlock = password === undefined ? [] : [`--password=${password}`];
  const out: string[] = [];
  for (const check of ['--check-linearization', '--check']) {
    const { code, stdout, stderr } = qpdf.run([...unlock, check, '/a.pdf'], { '/a.pdf': bytes });
    if (code !== 0 || /warning/i.test(stdout + stderr))
      out.push(`${check} ${code}: ${stdout}${stderr}`);
    if (check === '--check-linearization') expect(stdout).toContain('no linearization errors');
    else expect(stdout).toContain('File is linearized');
  }
  return out;
}

describe('the corpus', () => {
  it.each(files)('%s', async (file) => {
    const source = await readFile(new URL(file, corpus));
    const password = PASSWORDS[file];
    const pipeline = password === undefined ? pdf(source) : pdf(source, { password }).unlock();
    const out = await pipeline.save({ linearize: true, deterministic: true });
    expect(complaints(out)).toEqual([]);
    for (const algorithm of ['aes-128', 'aes-256'] as const) {
      const locked = await pipeline
        .protect({ userPassword: 'open', algorithm })
        .save({ linearize: true });
      expect(complaints(locked, 'open')).toEqual([]);
    }
  });
});

describe('built documents', () => {
  async function build(change: (doc: PDFDocument) => void | Promise<void>): Promise<Uint8Array> {
    const doc = await PDFDocument.create();
    const fonts = [
      await doc.embedFont(StandardFonts.Helvetica),
      await doc.embedFont(StandardFonts.Courier),
    ];
    for (let i = 0; i < 5; i++) {
      const page = doc.addPage([200, 200]);
      const font = fonts[i === 0 ? 0 : i % 2];
      if (font) page.drawText(`Page ${i + 1}`, { x: 20, y: 100, font });
    }
    await change(doc);
    return doc.save();
  }
  const name = (value: string): PDFName => PDFName.of(value);
  const outline = (doc: PDFDocument, direct: boolean): void => {
    const { context } = doc;
    const items = [0, 2].map((page) =>
      context.register(
        context.obj({ Title: PDFString.of(`To ${page}`), Dest: [doc.getPage(page).ref, 'Fit'] }),
      ),
    );
    const [first, last] = items as [(typeof items)[0], (typeof items)[0]];
    context.lookup(first, PDFDict).set(name('Next'), last);
    context.lookup(last, PDFDict).set(name('Prev'), first);
    const root = context.obj({ Type: 'Outlines', First: first, Last: last, Count: 2 });
    doc.catalog.set(name('Outlines'), direct ? root : context.register(root));
    if (!direct)
      for (const item of items)
        context
          .lookup(item, PDFDict)
          .set(name('Parent'), doc.catalog.get(name('Outlines')) as never);
  };

  const CASES: readonly [string, (doc: PDFDocument) => void | Promise<void>][] = [
    ['nothing special', () => undefined],
    ['outlines', (doc) => outline(doc, false)],
    ['outlines written in the catalog', (doc) => outline(doc, true)],
    [
      'outlines shown when the file opens',
      (doc) => {
        outline(doc, false);
        doc.catalog.set(name('PageMode'), name('UseOutlines'));
      },
    ],
    [
      'thumbnails, one shared',
      (doc) => {
        const image = doc.context.register(
          doc.context.stream(Uint8Array.of(0), {
            Width: 1,
            Height: 1,
            ColorSpace: 'DeviceGray',
            BitsPerComponent: 8,
          }),
        );
        const own = doc.context.register(
          doc.context.stream(Uint8Array.of(9), {
            Width: 1,
            Height: 1,
            ColorSpace: 'DeviceGray',
            BitsPerComponent: 8,
          }),
        );
        [image, own, image, image].forEach((thumb, i) =>
          doc.getPage(i).node.set(name('Thumb'), thumb),
        );
      },
    ],
    [
      'attributes inherited from the page tree',
      (doc) => {
        const tree = doc.catalog.Pages();
        tree.set(name('MediaBox'), doc.context.obj([0, 0, 300, 300]));
        tree.set(name('Rotate'), doc.context.obj(90));
        tree.set(name('Resources'), doc.context.obj({ Font: {} }));
        for (const page of doc.getPages().slice(1)) page.node.delete(name('MediaBox'));
      },
    ],
    [
      'the same page listed twice',
      (doc) => {
        const tree = doc.catalog.Pages();
        tree.Kids().push(doc.getPage(1).ref);
        tree.set(name('Count'), doc.context.obj(6));
      },
    ],
    [
      'an opening action, a page reached from outside the page tree',
      (doc) => {
        doc.catalog.set(name('OpenAction'), doc.context.obj([doc.getPage(3).ref, 'Fit']));
        const template = doc.context.register(
          doc.context.obj({
            Type: 'Page',
            MediaBox: [0, 0, 9, 9],
            Extra: doc.context.register(doc.context.obj({ A: 1 })),
          }),
        );
        doc.catalog.set(
          name('Names'),
          doc.context.obj({ Pages: { Names: [PDFString.of('a'), template] } }),
        );
      },
    ],
    ['one page', (doc) => [4, 3, 2, 1].forEach((i) => doc.removePage(i))],
    ['a title', (doc) => doc.setTitle('Title')],
    [
      'a reference to nothing',
      (doc) => {
        doc.getPage(0).node.set(name('Gone'), doc.context.nextRef());
        doc.catalog.set(name('Lang'), PDFHexString.fromText('fr'));
      },
    ],
  ];

  it.each(CASES)('%s', async (_, change) => {
    const source = await build(change);
    const out = await pdf(source).save({ linearize: true });
    expect(complaints(out)).toEqual([]);
    // Same pages, same look.
    const [before, after] = await Promise.all([
      pdf(source).toImages({ dpi: 36 }),
      pdf(out).toImages({ dpi: 36 }),
    ]);
    expect(after.map((image) => image.bytes)).toEqual(before.map((image) => image.bytes));
  });
});
