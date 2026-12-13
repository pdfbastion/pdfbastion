/**
 * `doc.layers()` and `setLayers`, read back through the library and checked on the rendered page.
 */
import { PDFDocument, PDFName, type PDFRef, PDFString } from '@cantoo/pdf-lib';
import { samplePdf } from '@pdfbastion/test-utils';
import { afterAll, describe, expect, it } from 'vitest';

import { decodePng } from './golden/golden.ts';
import {
  isPdfBastionError,
  type Layer,
  openDocument,
  pdf,
  type PdfBastionWarning,
  type SetLayersOptions,
} from './index.ts';
import { shutdownWorkerPool } from './runtime/run.ts';

afterAll(async () => {
  await shutdownWorkerPool();
});

const n = (value: string): PDFName => PDFName.of(value);

interface TestLayer {
  readonly name: string;
  /** `/Usage /View /ViewState` of the layer. */
  readonly view?: 'ON' | 'OFF';
}

/**
 * One page; layer `i` draws a black square at (20 i, 0), 20 points wide. `config` gets the layer
 * references and returns the default configuration.
 */
async function layered(
  layers: readonly TestLayer[],
  config: (refs: readonly PDFRef[]) => Record<string, unknown> = () => ({}),
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const { context, catalog } = doc;
  const refs = layers.map(({ name, view }) =>
    context.register(
      context.obj({
        Type: 'OCG',
        Name: PDFString.of(name),
        ...(view ? { Usage: { View: { ViewState: view } } } : {}),
      }),
    ),
  );
  const page = doc.addPage([20 * layers.length, 20]);
  page.node.set(
    n('Resources'),
    context.obj({ Properties: Object.fromEntries(refs.map((ref, i) => [`L${i}`, ref])) }),
  );
  const content = refs.map((_, i) => `/OC /L${i} BDC 0 g ${20 * i} 0 20 20 re f EMC`).join('\n');
  page.node.set(n('Contents'), context.register(context.flateStream(content)));
  const literal = config(refs) as Parameters<typeof context.obj>[0];
  catalog.set(n('OCProperties'), context.obj({ OCGs: refs, D: literal } as never));
  return doc.save();
}

async function layersOf(bytes: Uint8Array): Promise<Layer[]> {
  await using doc = await openDocument(bytes);
  return await doc.layers();
}

/** The names of the visible layers as `layers()` gives them, checked against the rendered page. */
async function visible(bytes: Uint8Array): Promise<string[]> {
  const doc = await PDFDocument.load(bytes);
  const layers = await layersOf(bytes);
  const [image] = await pdf(bytes).toImages({ dpi: 72 });
  if (!image) throw new Error('Expected a page');
  const { data, width } = await decodePng(image.bytes);
  const order = doc.catalog.lookup(n('OCProperties')) as unknown as {
    lookup: (key: PDFName) => { asArray: () => PDFRef[] };
  };
  const ids = order
    .lookup(n('OCGs'))
    .asArray()
    .map((ref) => `${ref.objectNumber}-${ref.generationNumber}`);
  for (const layer of layers) {
    const drawn = (data[(10 * width + 20 * ids.indexOf(layer.id) + 10) * 4] ?? 255) < 128;
    expect(drawn, layer.name).toBe(layer.visible);
  }
  return layers.filter((layer) => layer.visible).map((layer) => layer.name);
}

describe('layers()', () => {
  it('lists layers in the order of the layer list, with their groups', async () => {
    const bytes = await layered(
      [{ name: 'Loose' }, { name: 'Walls' }, { name: 'Doors' }, { name: 'Text' }],
      ([, walls, doors, text]) => ({
        Order: [text, [PDFString.of('Plan'), walls, [doors]]],
        OFF: [doors],
      }),
    );
    const layers = await layersOf(bytes);
    expect(layers.map(({ name, path, visible }) => ({ name, path, visible }))).toEqual([
      { name: 'Text', path: [], visible: true },
      { name: 'Walls', path: ['Text', 'Plan'], visible: true },
      { name: 'Doors', path: ['Text', 'Plan', 'Walls'], visible: false },
      { name: 'Loose', path: [], visible: true },
    ]);
    expect(new Set(layers.map((layer) => layer.id)).size).toBe(4);
  });

  it('is empty without layers', async () => {
    expect(await layersOf(await samplePdf({ pages: 1 }))).toEqual([]);
  });

  it('reads the base state and the state a layer gives itself on screen', async () => {
    const names = [{ name: 'A' }, { name: 'B' }];
    const baseOff = await layered(names, ([, b]) => ({ BaseState: 'OFF', ON: [b] }));
    expect(await visible(baseOff)).toEqual(['B']);
    const automatic = await layered([{ name: 'A', view: 'OFF' }, { name: 'B' }], (refs) => ({
      AS: [{ Event: 'View', Category: ['View'], OCGs: refs }],
    }));
    expect(await visible(automatic)).toEqual(['B']);
  });
});

describe('setLayers', () => {
  const set = (bytes: Uint8Array, options: SetLayersOptions): Promise<Uint8Array> =>
    pdf(bytes).setLayers(options).save();

  it.each(['ON', 'OFF'])('shows and hides layers (base state %s)', async (base) => {
    const bytes = await layered([{ name: 'A' }, { name: 'B' }, { name: 'C' }], ([a, b, c]) => ({
      BaseState: base,
      ...(base === 'ON' ? { OFF: [a] } : { ON: [b, c] }),
    }));
    expect(await visible(bytes)).toEqual(['B', 'C']);
    const changed = await set(bytes, { show: ['A'], hide: ['B'] });
    expect(await visible(changed)).toEqual(['A', 'C']);
    expect(await visible(await set(changed, { show: ['B'], hide: ['A', 'C'] }))).toEqual(['B']);
  });

  it('changes every layer of a name, or one by its id', async () => {
    const bytes = await layered([{ name: 'Note' }, { name: 'Note' }, { name: 'Plan' }]);
    expect(await visible(await set(bytes, { hide: ['Note'] }))).toEqual(['Plan']);
    const second = (await layersOf(bytes))[1]?.id ?? '';
    const out = await set(bytes, { hide: [second] });
    expect((await layersOf(out)).map((layer) => layer.visible)).toEqual([true, false, true]);
  });

  it('overrides the state a layer gives itself on screen', async () => {
    const layers: TestLayer[] = [
      { name: 'A', view: 'OFF' },
      { name: 'B', view: 'ON' },
    ];
    const bytes = await layered(layers, (refs) => ({
      AS: [{ Event: 'View', Category: ['View'], OCGs: refs }],
    }));
    expect(await visible(await set(bytes, { show: ['A'], hide: ['B'] }))).toEqual(['A']);
  });

  it('hides the other layers of a radio group', async () => {
    const bytes = await layered([{ name: 'FR' }, { name: 'EN' }, { name: 'Plan' }], (refs) => ({
      RBGroups: [refs.slice(0, 2)],
      OFF: [refs[1]],
    }));
    expect(await visible(await set(bytes, { show: ['EN'] }))).toEqual(['EN', 'Plan']);
  });

  it('warns about unknown layers and still changes the others', async () => {
    const warnings: PdfBastionWarning[] = [];
    const out = await pdf(await layered([{ name: 'A' }]))
      .setLayers({ hide: ['A', 'Nope'] })
      .save({ onWarning: (warning) => warnings.push(warning) });
    expect(await visible(out)).toEqual([]);
    expect(warnings.map(({ code, message }) => [code, message])).toEqual([
      ['LAYER_NOT_FOUND', 'The document has no layer "Nope".'],
    ]);
  });

  it('refuses contradictions and empty options', async () => {
    const bytes = await layered([{ name: 'A' }]);
    const id = (await layersOf(bytes))[0]?.id ?? '';
    for (const options of [{ show: ['A'], hide: [id] }, { show: ['X'], hide: ['X'] }, {}]) {
      const error = await set(bytes, options).catch((e: unknown) => e);
      expect(isPdfBastionError(error, 'INVALID_ARGUMENT')).toBe(true);
    }
  });

  it('can be saved incrementally', async () => {
    const bytes = await layered([{ name: 'A', view: 'ON' }, { name: 'B' }]);
    const out = await pdf(bytes)
      .setLayers({ hide: ['A'] })
      .save({ incremental: true });
    expect(out.subarray(0, bytes.length)).toEqual(bytes);
    expect(await visible(out)).toEqual(['B']);
  });
});
