import { type PDFDict, PDFDocument, PDFHexString, PDFName, type PDFRef } from '@cantoo/pdf-lib';
import { afterAll, describe, expect, it } from 'vitest';

import { encodeImage } from './engines/image/codecs.ts';
import {
  type AccessibilityIssue,
  checkAccessibility,
  configure,
  fromImages,
  fromText,
  pdf,
} from './index.ts';

/** A tag: its type, what is in it (`0`: a marked content), and its text. */
type Tag = readonly [type: string, children?: readonly (Tag | 0)[], alt?: string];

interface Options {
  readonly pages?: number;
  readonly roles?: Readonly<Record<string, string>>;
  readonly marked?: boolean;
  readonly change?: (doc: PDFDocument) => void;
}

/** A document with a title and a language, whose tags are on the last page. */
async function tagged(
  tags: readonly Tag[],
  { pages = 2, roles = {}, marked = true, change }: Options = {},
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pages; i += 1) doc.addPage([200, 200]).drawText(`Page ${i + 1}`, { size: 9 });
  const { context } = doc;
  const page = doc.getPage(pages - 1).ref;
  const write = ([S, children = [0], alt]: Tag): PDFRef => {
    const dict = context.obj({ Type: 'StructElem', S, Pg: page });
    dict.set(
      PDFName.of('K'),
      context.obj(children.map((child) => (child === 0 ? 0 : write(child)))),
    );
    if (alt !== undefined) dict.set(PDFName.of('Alt'), PDFHexString.fromText(alt));
    return context.register(dict);
  };
  const root = context.obj({ Type: 'StructTreeRoot', K: tags.map(write), RoleMap: roles });
  doc.catalog.set(PDFName.of('StructTreeRoot'), context.register(root));
  if (marked) doc.catalog.set(PDFName.of('MarkInfo'), context.obj({ Marked: true }));
  doc.setTitle('Report');
  doc.setLanguage('en');
  change?.(doc);
  return doc.save();
}

const rules = (issues: readonly AccessibilityIssue[]): string[] =>
  issues.map(({ rule, page }) => (page === undefined ? rule : `${rule} ${page}`));

const found = async (...args: Parameters<typeof tagged>): Promise<string[]> =>
  rules((await checkAccessibility(await tagged(...args))).issues);

const ROW = (cell: string): Tag => ['TR', [[cell], [cell]]];
const GOOD: readonly Tag[] = [
  [
    'Document',
    [
      ['H1'],
      ['P'],
      ['H2'],
      ['H3'],
      ['Figure', [0], 'A chart: sales grow'],
      ['H2'],
      ['Table', [ROW('TH'), ROW('TD')]],
    ],
  ],
];

afterAll(() => {
  configure({ workers: { enabled: true } });
});

describe('checkAccessibility', () => {
  it.each([true, false])('finds nothing in a good document (workers: %s)', async (enabled) => {
    configure({ workers: { enabled } });
    expect(await checkAccessibility(await tagged(GOOD))).toEqual({
      issues: [],
      checked: [
        'title',
        'language',
        'tags',
        'image-alt',
        'heading-order',
        'table-headers',
        'field-name',
        'page-text',
      ],
    });
  });

  it('says what could not be checked in a document without tags', async () => {
    const report = await checkAccessibility(await fromText({ text: 'Hello' }).save());
    expect(rules(report.issues)).toEqual(['title', 'language', 'tags']);
    expect(report.checked).toEqual(['title', 'language', 'tags', 'field-name', 'page-text']);
    expect(report.issues[0]?.message).toBe('The document has no title.');
  });

  it('finds pictures without a text', async () => {
    const tags: Tag[] = [
      ['Figure'],
      ['Figure', [0], '  '],
      ['Figure', [0], 'A map'],
      // Nothing in it: nothing to describe.
      ['Figure', []],
      ['Artifact', [['Figure']]],
    ];
    expect(await found(tags)).toEqual(['image-alt 2', 'image-alt 2']);
  });

  it('finds titles that skip a level, and those that do not start at 1', async () => {
    const report = await checkAccessibility(
      await tagged([['H2'], ['H4'], ['H1'], ['Sect', [['H2'], ['H3'], ['H6']]]]),
    );
    expect(report.issues.map(({ message }) => message)).toEqual([
      'The first title is of level 2, not 1.',
      'A title of level 4 comes after one of level 2.',
      'A title of level 6 comes after one of level 3.',
    ]);
  });

  it('finds tables without headers, one inside another included', async () => {
    const inner: Tag = ['Table', [ROW('TH')]];
    const tags: Tag[] = [
      [
        'Table',
        [
          ['THead', [ROW('TH')]],
          ['TBody', [ROW('TD')]],
        ],
      ],
      ['Table', [['TR', [['TD', [inner]], ['TD']]]]],
    ];
    expect(await found(tags)).toEqual(['table-headers 2']);
  });

  it('follows the names that a file gives to its tags', async () => {
    const roles = {
      Heading: 'Title2',
      Title2: 'H2',
      Picture: 'Figure',
      Loop: 'Again',
      Again: 'Loop',
    };
    expect(await found([['Heading'], ['Picture'], ['Loop']], { roles })).toEqual([
      'heading-order 2',
      'image-alt 2',
    ]);
  });

  it('is not lost in a tree that goes round, or that does not say it is there', async () => {
    const change = (doc: PDFDocument): void => {
      const root = doc.catalog.lookup(PDFName.of('StructTreeRoot')) as PDFDict;
      const loop = doc.context.nextRef();
      doc.context.assign(loop, doc.context.obj({ S: 'Sect', K: [loop, loop] }));
      root.set(PDFName.of('K'), loop);
    };
    expect(await found([], { change, marked: false })).toEqual(['tags']);
  });

  it('finds fields without a description', async () => {
    const change = (doc: PDFDocument): void => {
      const form = doc.getForm();
      const place = { x: 10, y: 10, width: 50, height: 20 };
      const named = form.createTextField('client.name');
      named.addToPage(doc.getPage(0), place);
      named.acroField.dict.set(PDFName.of('TU'), PDFHexString.fromText('Your name'));
      form.createCheckBox('client.agree').addToPage(doc.getPage(1), place);
      form.createTextField('hidden').addToPage(doc.getPage(1), { ...place, hidden: true });
    };
    const { issues } = await checkAccessibility(await tagged(GOOD, { change }));
    expect(issues).toEqual([
      {
        rule: 'field-name',
        message: 'The field "client.agree" has no description.',
        page: 2,
        field: 'client.agree',
      },
    ]);
  });

  it('finds the title in the XMP metadata, and a language that is not one', async () => {
    const xmp = (title: string) => (doc: PDFDocument) => {
      const text = `<x><dc:title><rdf:Alt><rdf:li xml:lang="x-default">${title}</rdf:li></rdf:Alt></dc:title></x>`;
      const stream = doc.context.flateStream(text, { Type: 'Metadata', Subtype: 'XML' });
      doc.catalog.set(PDFName.of('Metadata'), doc.context.register(stream));
      doc.setTitle('');
      doc.setLanguage('English');
    };
    expect(await found(GOOD, { change: xmp('Report') })).toEqual(['language']);
    expect(await found(GOOD, { change: xmp(' ') })).toEqual(['title', 'language']);
  });

  it('finds scanned pages, not those with a small picture', async () => {
    const data = new Uint8ClampedArray(40 * 40 * 4).fill(120);
    const image = await encodeImage({ data, width: 40, height: 40 }, 'png', 100);
    const scan = fromImages([image, image], { pageSize: 'A4' });
    const report = await checkAccessibility(await scan.save());
    expect(rules(report.issues).slice(3)).toEqual(['page-text 1', 'page-text 2']);
    const small = fromImages([image], { pageSize: 'A4', margin: 200 });
    expect(rules((await checkAccessibility(await small.save())).issues)).not.toContain(
      'page-text 1',
    );
    const read = scan.addText({ text: 'Read', at: { x: 9, y: 9 }, pages: '1' });
    expect(rules((await checkAccessibility(await read.save())).issues).slice(3)).toEqual([
      'page-text 2',
    ]);
  });

  it('takes a password and a signal, and refuses other options', async () => {
    const input = await tagged(GOOD);
    await expect(checkAccessibility(input, { signal: AbortSignal.abort() })).rejects.toMatchObject({
      code: 'ABORTED',
    });
    await expect(checkAccessibility(input, { pages: '1' } as never)).rejects.toMatchObject({
      code: 'INVALID_ARGUMENT',
    });
    expect((await checkAccessibility({ input, password: 'not needed' })).issues).toEqual([]);
  });
});

describe('setMetadata({ language })', () => {
  it('sets, reads and removes the language', async () => {
    const source = await fromText({ text: 'Bonjour' }).save();
    const french = await pdf(source).setMetadata({ language: 'fr-CA', title: 'Lettre' }).save();
    expect((await pdf(french).info()).metadata).toMatchObject({ language: 'fr-CA' });
    expect(rules((await checkAccessibility(french)).issues)).toEqual(['tags']);
    const added = await pdf(source).setMetadata({ language: 'fr' }).save({ incremental: true });
    expect((await pdf(added).info()).metadata.language).toBe('fr');
    const none = await pdf(french).setMetadata({ language: null }).save();
    expect((await pdf(none).info()).metadata).not.toHaveProperty('language');
  });

  it('refuses what is not a language', async () => {
    const source = await fromText({ text: 'Bonjour' }).save();
    for (const language of ['French', 'fr_FR', '', 'f']) {
      await expect(pdf(source).setMetadata({ language }).save(), language).rejects.toMatchObject({
        code: 'INVALID_ARGUMENT',
        message: expect.stringContaining('such as "fr"') as string,
      });
    }
  });
});
