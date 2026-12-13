/**
 * What belongs to the document but describes its pages follows them when they are copied or
 * moved: layers and page labels.
 */
import {
  type PDFArray,
  type PDFDict,
  PDFDocument,
  PDFName,
  type PDFObject,
  PDFRef,
  PDFString,
} from '@cantoo/pdf-lib';
import { samplePdf } from '@pdfbastion/test-utils';
import { afterAll, describe, expect, it } from 'vitest';

import { defaultLabels, pageLabelTexts, readPageLabels } from './engines/pdf-lib/page-labels.ts';
import { decodePng } from './golden/golden.ts';
import { isPdfBastionError, openDocument, type PageLabelRange, pdf } from './index.ts';
import { shutdownWorkerPool } from './runtime/run.ts';

afterAll(async () => {
  await shutdownWorkerPool();
});

const n = (value: string): PDFName => PDFName.of(value);

// ─── layers ──────────────────────────────────────────────────────────────────────────────────

interface LayeredOptions {
  /** One page per entry: a black square in the layer of that name. */
  readonly pages: readonly string[];
  readonly hidden?: readonly string[];
  /** Hidden unless listed as shown, instead of the opposite. */
  readonly baseOff?: boolean;
}

async function layeredPdf({ pages, hidden = [], baseOff = false }: LayeredOptions) {
  const doc = await PDFDocument.create();
  const { context, catalog } = doc;
  const layers = new Map<string, PDFRef>();
  for (const title of new Set(pages)) {
    layers.set(title, context.register(context.obj({ Type: 'OCG', Name: PDFString.of(title) })));
  }
  for (const title of pages) {
    const page = doc.addPage([100, 100]);
    const layer = layers.get(title) as PDFRef;
    page.node.set(n('Resources'), context.obj({ Properties: { L: layer } }));
    page.node.set(
      n('Contents'),
      context.register(context.flateStream('/OC /L BDC 0 g 20 20 60 60 re f EMC')),
    );
  }
  const refs = [...layers.values()];
  const off = [...layers].filter(([title]) => hidden.includes(title)).map(([, ref]) => ref);
  const on = refs.filter((ref) => !off.includes(ref));
  // One array shared by two keys, as many files have.
  const all = context.register(context.obj(refs));
  const config = context.obj({
    Order: [PDFString.of('Group'), ...refs.flatMap((ref) => [ref, [ref]])],
    Locked: all,
    RBGroups: [refs],
    AS: [{ Event: 'Print', Category: ['Print'], OCGs: all }],
  });
  if (baseOff) config.set(n('BaseState'), n('OFF'));
  config.set(n(baseOff ? 'ON' : 'OFF'), context.obj(baseOff ? on : off));
  catalog.set(n('OCProperties'), context.obj({ OCGs: all, D: config }));
  return doc.save();
}

/** Whether the square of each page is drawn. */
async function drawn(bytes: Uint8Array): Promise<boolean[]> {
  const images = await pdf(bytes).toImages({ dpi: 72 });
  return Promise.all(
    images.map(async (image) => {
      const { data, width } = await decodePng(image.bytes);
      return (data[(50 * width + 50) * 4] ?? 255) < 128;
    }),
  );
}

/** The layer settings, with names for references. */
async function layerConfig(bytes: Uint8Array): Promise<Record<string, unknown> | undefined> {
  const doc = await PDFDocument.load(bytes);
  const properties = doc.catalog.lookup(n('OCProperties')) as PDFDict | undefined;
  if (!properties) return undefined;
  const plain = (value: PDFObject | undefined): unknown => {
    const object = value instanceof PDFRef ? doc.context.lookup(value) : value;
    if (object instanceof PDFString) return `"${object.decodeText()}"`;
    const layer = (object as PDFDict | undefined)?.get?.(n('Name'));
    if (layer instanceof PDFString) return layer.decodeText();
    const items = (object as PDFArray | undefined)?.asArray?.();
    return items ? items.map(plain) : String(object);
  };
  const config = properties.lookup(n('D')) as PDFDict;
  const out: Record<string, unknown> = { OCGs: plain(properties.get(n('OCGs'))) };
  for (const key of ['ON', 'OFF', 'Order', 'Locked', 'RBGroups']) {
    if (config.has(n(key))) out[key] = plain(config.get(n(key)));
  }
  const automatic = config.lookup(n('AS')) as PDFArray | undefined;
  if (automatic) out['AS'] = automatic.asArray().map((e) => plain((e as PDFDict).get(n('OCGs'))));
  return out;
}

describe('layers', () => {
  it('stay hidden in the files merged in', async () => {
    const draft = await layeredPdf({ pages: ['Draft', 'Text'], hidden: ['Draft'] });
    expect(await drawn(draft)).toEqual([false, true]);
    const out = await pdf(await samplePdf({ pages: 1, size: [100, 100] }))
      .merge([draft, draft])
      .save();
    expect((await drawn(out)).slice(1)).toEqual([false, true, false, true]);
  });

  it.each([
    [false, false],
    [false, true],
    [true, false],
    [true, true],
  ])('keep their state when defaults differ (hidden: %s into %s)', async (from, into) => {
    const main = await layeredPdf({ pages: ['A', 'B'], hidden: ['A'], baseOff: into });
    const other = await layeredPdf({ pages: ['C', 'D'], hidden: ['D'], baseOff: from });
    const out = await pdf(main).merge([other], { at: 'start' }).save();
    expect(await drawn(out)).toEqual([true, false, false, true]);
    expect((await layerConfig(out))?.['OCGs']).toEqual(['A', 'B', 'C', 'D']);
  });

  it('stay hidden in the parts of a split, without the layers of the other parts', async () => {
    const source = await layeredPdf({ pages: ['A', 'B', 'C'], hidden: ['B', 'C'] });
    const [first, second] = await pdf(source)
      .split({ ranges: ['1-2', '3'] })
      .saveAll();
    if (!first || !second) throw new Error('Expected two parts');
    expect(await drawn(first.bytes)).toEqual([true, false]);
    expect(await drawn(second.bytes)).toEqual([false]);
    expect(await layerConfig(first.bytes)).toEqual({
      OCGs: ['A', 'B'],
      OFF: ['B'],
      Order: ['"Group"', 'A', ['A'], 'B', ['B']],
      Locked: ['A', 'B'],
      RBGroups: [['A', 'B']],
      AS: [['A', 'B']],
    });
    expect(await layerConfig(second.bytes)).toEqual({
      OCGs: ['C'],
      OFF: ['C'],
      Order: ['"Group"', 'C', ['C']],
      Locked: ['C'],
      AS: [['C']],
    });
  });

  it('are not added to files without any', async () => {
    const plain = await samplePdf({ pages: 2 });
    expect(await layerConfig(await pdf(plain).merge([plain]).save())).toBeUndefined();
  });
});

// ─── page labels ─────────────────────────────────────────────────────────────────────────────

/** i, ii, 1, 2, A-5 */
async function labelledPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.load(await samplePdf({ pages: 5 }));
  const { context, catalog } = doc;
  catalog.set(
    n('PageLabels'),
    context.obj({
      Kids: [
        { Limits: [0, 2], Nums: [0, { S: 'r' }, 2, { S: 'D' }] },
        { Limits: [4, 4], Nums: [4, { S: 'D', P: PDFString.of('A-'), St: 5 }] },
      ],
    }),
  );
  return doc.save();
}

async function labels(bytes: Uint8Array): Promise<string[] | undefined> {
  return readPageLabels(await PDFDocument.load(bytes))?.map(
    ({ style, prefix, number }) => `${prefix}${style === undefined ? '' : `${style}${number}`}`,
  );
}

describe('page labels', () => {
  it('follow their page when pages are removed, extracted or reordered', async () => {
    const input = await labelledPdf();
    expect(await labels(input)).toEqual(['r1', 'r2', 'D1', 'D2', 'A-D5']);
    expect(await labels(await pdf(input).removePages([1, 3]).save())).toEqual(['r2', 'D2', 'A-D5']);
    expect(await labels(await pdf(input).extractPages('3-last').save())).toEqual([
      'D1',
      'D2',
      'A-D5',
    ]);
    expect(await labels(await pdf(input).reorder([5, 4, 3, 2, 1]).save())).toEqual([
      'A-D5',
      'D2',
      'D1',
      'r2',
      'r1',
    ]);
  });

  it('are repeated on duplicates and empty on blank pages', async () => {
    const input = await labelledPdf();
    const doubled = await pdf(input)
      .duplicate({ pages: [1, 3], copies: 2 })
      .save();
    expect(await labels(doubled)).toEqual(['r1', 'r1', 'r1', 'r2', 'D1', 'D1', 'D1', 'D2', 'A-D5']);
    const blank = await pdf(input).insertBlank({ after: 2, count: 2 }).save();
    expect(await labels(blank)).toEqual(['r1', 'r2', '', '', 'D1', 'D2', 'A-D5']);
  });

  it('follow their page into the parts of a split', async () => {
    const parts = await pdf(await labelledPdf())
      .split({ every: 2 })
      .saveAll();
    expect(await Promise.all(parts.map((part) => labels(part.bytes)))).toEqual([
      ['r1', 'r2'],
      ['D1', 'D2'],
      ['A-D5'],
    ]);
  });

  it('are kept by a merge, where files without labels are numbered from 1', async () => {
    const input = await labelledPdf();
    const plain = await samplePdf({ pages: 2 });
    const own = ['r1', 'r2', 'D1', 'D2', 'A-D5'];
    expect(await labels(await pdf(plain).merge([input, plain]).save())).toEqual([
      'D1',
      'D2',
      ...own,
      'D1',
      'D2',
    ]);
    const inside = await pdf(input)
      .merge([plain], { at: { after: 1 } })
      .save();
    expect(await labels(inside)).toEqual(['r1', 'D1', 'D2', 'r2', 'D1', 'D2', 'A-D5']);
  });

  it('are not added to documents without any', async () => {
    const plain = await samplePdf({ pages: 3 });
    expect(await labels(await pdf(plain).removePages([1]).merge([plain]).save())).toBeUndefined();
  });

  it('are numbered from 1 before the first range', async () => {
    const doc = await PDFDocument.load(await samplePdf({ pages: 3 }));
    doc.catalog.set(n('PageLabels'), doc.context.obj({ Nums: [2, { S: 'A' }] }));
    expect(readPageLabels(doc)).toEqual([
      ...defaultLabels(2),
      { style: 'A', prefix: '', number: 1 },
    ]);
  });
});

/** The labels as a user of the library reads them. */
async function shown(bytes: Uint8Array): Promise<string[]> {
  await using doc = await openDocument(bytes);
  return await doc.pageLabels();
}

describe('pageLabels()', () => {
  it('gives the labels readers show', async () => {
    expect(await shown(await labelledPdf())).toEqual(['i', 'ii', '1', '2', 'A-5']);
    expect(await shown(await samplePdf({ pages: 3 }))).toEqual(['1', '2', '3']);
  });

  it.each([
    ['r', 1994, 'mcmxciv'],
    ['R', 49, 'XLIX'],
    ['a', 26, 'z'],
    ['a', 27, 'aa'],
    ['A', 55, 'CCC'],
    ['D', 12, '12'],
    // Numbers no reader could show in full.
    ['r', 1_000_000_000, '1000000000'],
    ['A', 1_000_000_000, '1000000000'],
    ['r', -3, '-3'],
  ])('writes %s %i as %s', async (style, start, expected) => {
    const doc = await PDFDocument.load(await samplePdf({ pages: 1 }));
    doc.catalog.set(n('PageLabels'), doc.context.obj({ Nums: [0, { S: style, St: start }] }));
    expect(pageLabelTexts(doc)).toEqual([expected]);
  });
});

describe('setPageLabels', () => {
  const set = async (pages: number, ranges: readonly PageLabelRange[]): Promise<Uint8Array> =>
    pdf(await samplePdf({ pages }))
      .setPageLabels(ranges)
      .save();

  it('numbers pages by ranges, in any order', async () => {
    const out = await set(9, [
      { from: 4, start: 10 },
      { from: 1, style: 'lowerRoman' },
      { from: 6, style: 'upperLetters', prefix: 'Annex ' },
      { from: 8, style: 'none', prefix: 'Index' },
      { from: -1, style: 'upperRoman', start: 4 },
    ]);
    expect(await shown(out)).toEqual([
      'i',
      'ii',
      'iii',
      '10',
      '11',
      'Annex A',
      'Annex B',
      'Index',
      'IV',
    ]);
  });

  it('numbers the pages before the first range from 1, and keeps any script in a prefix', async () => {
    const out = await set(4, [{ from: 3, style: 'lowerLetters', prefix: 'ملحق é-' }]);
    expect(await shown(out)).toEqual(['1', '2', 'ملحق é-a', 'ملحق é-b']);
  });

  it('replaces the labels, or removes them with an empty list', async () => {
    const input = await labelledPdf();
    const replaced = await pdf(input)
      .setPageLabels([{ from: 1 }])
      .save();
    expect(await shown(replaced)).toEqual(['1', '2', '3', '4', '5']);
    expect(await labels(await pdf(input).setPageLabels([]).save())).toBeUndefined();
  });

  it('can be saved incrementally', async () => {
    const input = await samplePdf({ pages: 2 });
    const out = await pdf(input)
      .setPageLabels([{ from: 1, style: 'lowerRoman' }])
      .save({ incremental: true });
    expect(out.subarray(0, input.length)).toEqual(input);
    expect(await shown(out)).toEqual(['i', 'ii']);
  });

  it.each([
    ['two ranges on one page', [{ from: 3 }, { from: -1 }], 'INVALID_ARGUMENT'],
    ['a page that does not exist', [{ from: 4 }], 'PAGE_OUT_OF_RANGE'],
    ['a start below 1', [{ from: 1, start: 0 }], 'INVALID_ARGUMENT'],
  ] as const)('refuses %s', async (_name, ranges, code) => {
    const error = await set(3, ranges).catch((e: unknown) => e);
    expect(isPdfBastionError(error, code)).toBe(true);
  });
});
