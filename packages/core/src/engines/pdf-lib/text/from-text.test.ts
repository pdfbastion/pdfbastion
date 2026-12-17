/**
 * `fromText()` and `fromMarkdown()` through the public pipeline: what the pages show is read back
 * with PDFium.
 */
import { PDFDocument } from '@cantoo/pdf-lib';
import { testFont } from '@pdfbastion/test-utils';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { FromMarkdownOptions } from '../../../api/operations.ts';
import type { PdfPipeline } from '../../../api/pipeline.ts';
import type { PdfBastionWarning } from '../../../api/results.ts';
import type { Recipe } from '../../../api/recipe.ts';
import { configure } from '../../../config.ts';
import { openDocument } from '../../../document.ts';
import { isPdfBastionError, type PdfBastionError } from '../../../errors.ts';
import { fromMarkdown, fromText, pdf, runRecipe } from '../../../pipeline.ts';
import { parseMarkdown } from './markdown.ts';

beforeAll(() => {
  configure({ workers: { enabled: false } });
});
afterAll(() => {
  configure({ workers: { enabled: true } });
});

const markdown = (text: string, options?: FromMarkdownOptions): PdfPipeline =>
  fromMarkdown({ text }, options);

async function failure(run: () => Promise<unknown>): Promise<PdfBastionError> {
  try {
    await run();
  } catch (error) {
    if (isPdfBastionError(error)) return error;
    throw error;
  }
  throw new Error('Expected a failure');
}

async function saved(
  pipeline: PdfPipeline,
): Promise<{ bytes: Uint8Array<ArrayBuffer>; warnings: PdfBastionWarning[] }> {
  const warnings: PdfBastionWarning[] = [];
  const bytes = await pipeline.save({ onWarning: (warning) => warnings.push(warning) });
  return { bytes, warnings };
}

const codes = (warnings: readonly PdfBastionWarning[]): string[] =>
  warnings.map(({ code }) => code);

async function picture(width: number, height: number): Promise<Uint8Array> {
  const blank = await PDFDocument.create();
  blank.addPage([width, height]);
  const [image] = await pdf(await blank.save()).toImages({ dpi: 72 });
  return image?.bytes ?? new Uint8Array();
}

describe('fromText', () => {
  it('keeps the lines, and starts a page at a form feed', async () => {
    const text = 'First line\n\n    Indented   with   spaces\nLast\fSecond page';
    const pipeline = fromText({ text }, { font: 'Courier' });
    expect((await pipeline.info()).pageCount).toBe(2);
    const runs = await pipeline.toText({ withPositions: true });
    const x = (start: string): number | undefined =>
      runs.find((run) => run.text.startsWith(start))?.area.x;
    expect(Math.abs((x('First') ?? 0) - 56)).toBeLessThan(1);
    // 4 characters of Courier at 11 points.
    expect(Math.abs((x('Indented') ?? 0) - 56 - 4 * 6.6)).toBeLessThan(1.5);
    expect((await pipeline.toText()).split('\f')[1]).toBe('Second page');
  });

  it('reads back what toText() gives', async () => {
    const text = 'One\nTwo\fThree';
    expect(await fromText({ text }).toText()).toBe(text);
  });

  it('wraps long lines between words, inside the margins', async () => {
    const text = 'A sentence that goes on. '.repeat(40).trim();
    const runs = await fromText({ text }, { margin: 100, pageSize: 'A5' }).toText({
      withPositions: true,
    });
    expect(runs.length).toBeGreaterThan(10);
    for (const { area } of runs) {
      expect(area.x).toBeGreaterThan(99);
      expect(area.x + area.width).toBeLessThan(419.53 - 99);
    }
    expect(runs.map((run) => run.text).join(' ')).toBe(text);
  });

  it('cuts a word longer than a line, without losing a letter', async () => {
    const word = 'abcdefghij'.repeat(60);
    const runs = await fromText({ text: word }).toText({ withPositions: true });
    expect(runs.length).toBeGreaterThan(3);
    expect(runs.map((run) => run.text).join('')).toBe(word);
  });

  it('takes files in UTF-8 and UTF-16, and refuses others', async () => {
    const utf16 = new Uint8Array([0xff, 0xfe, 0xe9, 0x00, 0x74, 0x00, 0xe9, 0x00]);
    expect(await fromText(utf16).toText()).toBe('été');
    const bom = new Uint8Array([0xef, 0xbb, 0xbf, 0x41]);
    expect(await fromText(new Blob([bom])).toText()).toBe('A');
    const latin1 = new Uint8Array([0xe9, 0x74, 0xe9]);
    const error = await failure(() => fromText(latin1).save());
    expect([error.code, error.message]).toEqual([
      'INVALID_INPUT',
      expect.stringContaining('UTF-8'),
    ]);
  });

  it('makes one blank page from nothing', async () => {
    expect((await fromText({ text: '' }).info()).pageCount).toBe(1);
    expect((await markdown('').info()).pageCount).toBe(1);
  });

  it('can be followed by other steps', async () => {
    const pages = fromText({ text: 'a\fb\fc' }).removePages([2]).pageNumbers({ format: 'p{page}' });
    expect(await pages.toText()).toBe('a\np1\fc\np2');
  });
});

describe('characters', () => {
  it('names the first one that cannot be written', async () => {
    const standard = await failure(() => fromText({ text: 'a Ω' }).save());
    expect(standard.code).toBe('INVALID_ARGUMENT');
    expect(standard.message).toContain('"Ω" (U+03A9) is not in the standard PDF fonts');
    const complex = await failure(() => markdown('مرحبا').save());
    expect(complex.message).toContain('script that the library cannot write yet');
  });

  it('replaces them on request, with one warning', async () => {
    const { bytes, warnings } = await saved(
      fromText({ text: 'aΩb ΩΨ' }, { missingCharacters: 'replace' }),
    );
    expect(await pdf(bytes).toText()).toBe('a?b ??');
    expect(codes(warnings)).toEqual(['CHARACTERS_REPLACED']);
    expect(warnings[0]?.message).toContain('"Ω" (U+03A9), "Ψ" (U+03A8).');
  });

  it('writes close characters instead of failing, and drops those that show nothing', async () => {
    // Narrow space, thin space, hard hyphen, minus, joiner, soft hyphen, variant.
    const text = '1 250 € a‑b −5 c​d e­f g️';
    expect(await fromText({ text }).toText()).toBe('1 250 € a-b -5 cd ef g');
  });

  it('never writes complex scripts, even when the font has them', async () => {
    const file = testFont('aا');
    const error = await failure(() => fromText({ text: 'ا' }, { font: { file } }).save());
    expect(error.message).toContain('cannot write yet');
  });
});

describe('fromMarkdown', () => {
  it('lays out every kind of block', async () => {
    const text = [
      '# Title', '', 'Some **bold**, *italic*, ~~gone~~ and `code`.', '', '## Part', '',
      '- one', '- two', '  1. deep', '- [x] done', '', '> quoted', '', '```js', 'const a = 1', '```', '',
      '| A | B |', '| - | -: |', '| c | 12 |', '', '---', '', 'End\\', 'of text.',
    ].join('\n'); /* prettier-ignore */
    const { bytes, warnings } = await saved(markdown(text));
    expect(warnings).toEqual([]);
    const out = await pdf(bytes).toText();
    for (const part of [
      'Title',
      'Some bold, italic, gone and code.',
      'Part',
      'one',
      'two',
      '1.',
      'deep',
      'done',
      'quoted',
      'const a = 1',
      'A',
      'B',
      'c',
      '12',
      'End\nof text.',
    ]) /* prettier-ignore */ {
      expect(out).toContain(part);
    }
    expect(out).not.toMatch(/[*~`#|]|\[x\]/);
    const runs = await pdf(bytes).toText({ withPositions: true });
    const size = (start: string): number | undefined =>
      runs.find((run) => run.text.startsWith(start))?.fontSize;
    expect(size('Title')).toBeCloseTo(22, 1);
    expect(size('Some')).toBeCloseTo(11, 1);
  });

  it('makes bookmarks of the headings, inside each other', async () => {
    const text = `# One\n\n## Two\n\n#### Deep\n\n${'text\n\n'.repeat(80)}\n\n# *Three*\n`;
    await using doc = await openDocument(await markdown(text).save());
    const [one, three, ...others] = await doc.bookmarks();
    expect(others).toEqual([]);
    expect(one).toMatchObject({
      title: 'One',
      page: 1,
      children: [{ title: 'Two', children: [{ title: 'Deep' }] }],
    });
    expect(three).toMatchObject({ title: 'Three', page: doc.pageCount });
    await using without = await openDocument(await markdown(text, { bookmarks: false }).save());
    expect(await without.bookmarks()).toEqual([]);
  });

  it('keeps links to the web only', async () => {
    const text =
      '[a](https://example.com/é) [b](mailto:a@b.c) [c](other.md) [d](#part) [e](javascript:alert(1)) <https://x.org>';
    const doc = await PDFDocument.load(await markdown(text).save());
    const links = (doc.getPage(0).node.Annots()?.asArray() ?? []).map((ref) =>
      doc.context.lookup(ref)?.toString(),
    );
    expect(links).toHaveLength(3);
    expect(links.join(' ')).toContain('https://example.com/%C3%A9');
    expect(links.join(' ')).toContain('mailto:a@b.c');
    expect(links.join(' ')).not.toContain('javascript');
  });

  it('draws the images it is given, and writes the text of the others', async () => {
    const text = 'Before ![Logo](my%20logo.png) after\n\n![A chart](chart.png)\n\n![](x.png)';
    const { bytes, warnings } = await saved(
      markdown(text, { images: { 'my logo.png': await picture(80, 40) } }),
    );
    expect(await pdf(bytes).extractImages()).toHaveLength(1);
    const out = await pdf(bytes).toText();
    expect(out).toContain('[A chart]');
    expect(out).toContain('[x.png]');
    expect(out).not.toContain('Logo');
    expect(codes(warnings)).toEqual(['IMAGE_NOT_INCLUDED']);
    expect(warnings[0]?.message).toContain('"chart.png", "x.png"');
  });

  it('fits a large image in the page', async () => {
    const bytes = await markdown('![a](a)', { images: { a: await picture(3000, 3000) } }).save();
    expect((await pdf(bytes).info()).pageCount).toBe(1);
  });

  it('leaves HTML out, with a warning, but not comments and line breaks', async () => {
    const html = await saved(markdown('a <b>bold</b>\n\n<div>gone</div>\n\nb'));
    expect(await pdf(html.bytes).toText()).toBe('a bold\nb');
    expect(codes(html.warnings)).toEqual(['HTML_IGNORED']);
    const quiet = await saved(markdown('one<br>two <!-- c -->\n\n<!-- d -->'));
    expect(await pdf(quiet.bytes).toText()).toBe('one\ntwo');
    expect(quiet.warnings).toEqual([]);
  });

  it('repeats the header of a table on each page, and cuts a row taller than a page', async () => {
    const rows = Array.from({ length: 90 }, (_, i) => `| row ${i} | x |`).join('\n');
    const long = await markdown(`| Name | Value |\n|-|-|\n${rows}`).toText();
    const pages = long.split('\f');
    expect(pages.length).toBeGreaterThan(1);
    for (const page of pages) expect(page).toContain('Name');
    for (let i = 0; i < 90; i += 1) expect(long).toMatch(new RegExp(`row ${i}\\b`));

    const words = Array.from({ length: 3000 }, (_, i) => `w${i}`);
    const tall = await markdown(`| A | B |\n|-|-|\n| ${words.join(' ')} | b |`).toText();
    expect(tall.split('\f').length).toBeGreaterThan(1);
    expect(tall.match(/w\d+/g)).toEqual(words);
  });

  it('never leaves a heading or the header of a table alone at the end of a page', async () => {
    for (let lines = 20; lines < 50; lines += 1) {
      const filler = 'text\n\n'.repeat(lines);
      const [first = ''] = (await markdown(`${filler}# Heading\n\nnext`).toText()).split('\f');
      expect(first.includes('Heading')).toBe(first.includes('next'));
      const table = `${filler}| Header |\n|-|\n| first |`;
      const [page = ''] = (await markdown(table).toText()).split('\f');
      expect(page.includes('Header')).toBe(page.includes('first'));
    }
  });

  it('stays inside the margins, whatever the depth', async () => {
    const deep = Array.from({ length: 48 }, (_, i) => `${' '.repeat(i * 2)}- item ${i}`).join('\n');
    const runs = await markdown(deep).toText({ withPositions: true });
    for (const { area } of runs) expect(area.x + area.width).toBeLessThan(595.28 - 56);
    expect(runs.map((run) => run.text).join(' ')).toContain('item 47');
  });

  it('uses the fonts it is given, the closest one for a style left out', async () => {
    const regular = testFont('abcdΩ •');
    const bytes = await markdown('# Ω\n\n**a** *b* `c`\n\n- d', { fonts: { regular } }).save();
    const { fonts } = await pdf(bytes).info();
    expect(fonts.every((font) => font.embedded)).toBe(true);
  });

  it.each<[string, () => PdfPipeline, string]>([
    ['a string without a file', () => fromMarkdown({} as never), 'needs a file, or { text }'],
    ['nothing', () => fromText(undefined as never), 'needs a file, or { text }'],
    ['an unknown key', () => fromText({ text: 'a', txt: 1 } as never), '"txt"'],
    ['an unknown option', () => markdown('a', { margins: 3 } as never), '"margins"'],
    ['margins without room', () => markdown('a', { margin: 400 }), 'no room'],
    ['a wrong size', () => markdown('a', { fontSize: 0 }), '"fontSize"'],
  ])('refuses %s', async (_, build, message) => {
    const error = await failure(async () => build().save());
    expect(error.code).toBe('INVALID_ARGUMENT');
    expect(error.message).toContain(message);
  });

  it('cannot be added to a pipeline', async () => {
    const error = await failure(async () =>
      markdown('a')
        .op('fromText', {} as never)
        .save(),
    );
    expect(error.message).toContain('use fromText()');
  });
});

describe('recipes', () => {
  it('hold neither the text nor the images', async () => {
    const image = await picture(20, 20);
    const pipeline = markdown('Very private ![a](b.png)', { images: { 'b.png': image } });
    const recipe = pipeline.toRecipe();
    expect(JSON.stringify(recipe)).not.toContain('private');
    expect(recipe.inputs.map(({ kind }) => kind).sort()).toEqual(['file', 'image']);
    const replayed = JSON.parse(JSON.stringify(recipe)) as Recipe;
    const source = new TextEncoder().encode('Another one ![a](b.png)');
    const inputs = Object.fromEntries(
      recipe.inputs.map(({ id, kind }) => [id, kind === 'image' ? image : source]),
    );
    const result = await runRecipe(replayed, { inputs });
    if (result.kind !== 'pdf') throw new Error(result.kind);
    expect(await pdf(result.bytes).toText()).toBe('Another one');
    expect(await pdf(result.bytes).extractImages()).toHaveLength(1);
  });

  it('give the same bytes twice', async () => {
    const once = await markdown('# A\n\n[b](https://c.d)').save({ deterministic: true });
    expect(await markdown('# A\n\n[b](https://c.d)').save({ deterministic: true })).toEqual(once);
  });
});

describe('hostile texts', () => {
  it.each([
    ['emphasis', '*a '.repeat(30_000)],
    ['brackets', '['.repeat(30_000)],
    ['backticks', '`a'.repeat(20_000)],
    ['links', '[a]('.repeat(20_000)],
    ['one word', 'x'.repeat(60_000)],
    ['columns', `${'|a'.repeat(1000)}|\n${'|-'.repeat(1000)}|\n${'|b'.repeat(1000)}|`],
  ])('does not hang on %s', async (_, text) => {
    const start = performance.now();
    await markdown(text).save();
    expect(performance.now() - start).toBeLessThan(10_000);
  });

  it('refuses what is nested too deeply, rather than losing it', async () => {
    const lists = (count: number): string =>
      Array.from({ length: count }, (_, i) => `${' '.repeat(i * 2)}- item ${i}`).join('\n');
    const deep = [3000, 99, 100, 101].map((count) => `${'>'.repeat(count)} x`);
    for (const text of [...deep, ...[49, 50, 51, 52, 60].map(lists)]) {
      const error = await failure(() => markdown(text).save());
      expect([error.code, error.message]).toEqual([
        'INVALID_INPUT',
        expect.stringContaining('inside each other'),
      ]);
    }
    for (let count = 40; count < 49; count += 1) {
      expect(await markdown(lists(count)).toText()).toContain(`item ${count - 1}`);
    }
    expect(await markdown(`${'>'.repeat(60)} kept`).toText()).toBe('kept');
  });

  it('stops at the limit of pages', async () => {
    configure({ limits: { maxPages: 3 } });
    try {
      const error = await failure(() => fromText({ text: 'a\f'.repeat(1000) }).save());
      expect(error.code).toBe('LIMIT_EXCEEDED');
    } finally {
      configure({ limits: { maxPages: undefined } });
    }
  });

  it('can be stopped', async () => {
    const controller = new AbortController();
    const run = markdown('text\n\n'.repeat(50_000)).save({ signal: controller.signal });
    setTimeout(() => {
      controller.abort();
    }, 20);
    expect((await failure(() => run)).code).toBe('ABORTED');
  });
});

describe('parseMarkdown', () => {
  it('reads what the layout needs', () => {
    const { blocks } = parseMarkdown('3. a\n4. b\n\n   c\n\n| x | y | z |\n|:-|:-:|-:|\n| 1 | 2 |');
    expect(blocks).toMatchObject([
      { type: 'list', start: 3, tight: false, items: [{}, {}] },
      {
        type: 'table',
        align: ['left', 'center', 'right'],
        rows: [
          [{}, {}, {}],
          [{}, {}, {}],
        ],
      },
    ]);
  });

  it('tells a task from a text in brackets', () => {
    const { blocks } = parseMarkdown('- [ ] a\n- [X] b\n- [y] c\n- [x](d)');
    const done = blocks[0]?.type === 'list' ? blocks[0].items.map((item) => item.done) : [];
    expect(done).toEqual([false, true, undefined, undefined]);
  });
});
