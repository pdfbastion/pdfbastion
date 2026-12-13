/** What the library answers to a wrong option: which one, and what it must be. */
/* eslint-disable @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access,
   @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-assignment --
   mistakes that only JavaScript lets through, so the calls are not typed */
import { samplePdf } from '@pdfbastion/test-utils';
import { describe, expect, it } from 'vitest';

import { configure } from '../config.ts';
import { openDocument } from '../document.ts';
import { isPdfBastionError, type PdfBastionError } from '../errors.ts';
import { fromImages, pdf, runRecipe } from '../pipeline.ts';

const input = await samplePdf({ pages: 2 });

async function failure(run: () => unknown): Promise<PdfBastionError> {
  try {
    await run();
  } catch (error) {
    if (isPdfBastionError(error)) return error;
    throw error;
  }
  throw new Error('Expected a failure');
}

/** Calls as JavaScript allows them: TypeScript refuses all of these. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;
const start = (): Loose => pdf(input);
const area = { x: 1, y: 1, width: 10, height: 10 };
const at = { x: 1, y: 1 };

const OPERATIONS: [string, (p: Loose) => Loose, string][] = [
  ['an unknown option', (p) => p.rotate({ degrees: 90, page: 1 }), 'unknown option "page".'],
  ['several', (p) => p.rotate({ degrees: 90, a: 1, b: 1 }), 'unknown options "a" and "b".'],
  [
    'the values allowed',
    (p) => p.rotate({ degrees: 45 }),
    '"degrees" must be 90, 180, 270, -90, -180 or -270.',
  ],
  [
    'a missing option',
    (p) => p.rotate({}),
    '"degrees" is missing: it must be 90, 180, 270, -90, -180 or -270.',
  ],
  [
    'a missing option inside another',
    (p) => p.addText({ text: 'a', at: { x: 1 } }),
    '"at.y" is missing.',
  ],
  ['a type', (p) => p.addText({ text: 3, at }), '"text" must be a string.'],
  ['several types', (p) => p.extractPages(2), '"pages" must be a string or an array.'],
  ['a whole number', (p) => p.pageNumbers({ start: 1.5 }), '"start" must be a whole number.'],
  ['a lower limit', (p) => p.pageNumbers({ size: 0 }), '"size" must be more than 0.'],
  ['an upper limit', (p) => p.watermark({ text: 'a', opacity: 3 }), '"opacity" must be at most 1.'],
  ['an empty list', (p) => p.reorder([]), '"order" must not be empty.'],
  ['our own checks', (p) => p.extractPages([0]), '"pages[0]": Pages start at 1.'],
  ['a choice with nothing given', (p) => p.crop({}), '"area" or "margins" is missing.'],
  [
    'a choice with both given',
    (p) => p.crop({ area, margins: 2 }),
    '"margins" cannot be used with "area".',
  ],
  [
    'a typing mistake in a choice',
    (p) => p.watermark({ text: 'a', opacit: 1 }),
    'unknown option "opacit".',
  ],
  [
    'an unknown kind',
    (p) => p.addShape({ shape: { type: 'circle', x: 1 } }),
    '"shape.type" must be "rectangle", "ellipse" or "line".',
  ],
];

describe('operations', () => {
  it.each(OPERATIONS)('name %s', async (_, build, message) => {
    const error = await failure(() => build(start()).save());
    expect(error.code).toBe('INVALID_ARGUMENT');
    expect(error.message).toMatch(/^Invalid arguments for "\w+": /);
    expect(error.message.replace(/^.*?": /, '')).toBe(message);
  });

  it('gives each problem in the details, and shortens long lists', async () => {
    const error = await failure(() => start().reorder(['a', 'b', 'c', 'd', 'e', 'f', 'g']).save());
    expect(error.message).toContain('"order[4]" must be a number; and 2 more.');
    expect(error.details['issues']).toHaveLength(7);
    expect((error.details['issues'] as unknown[])[0]).toEqual({
      path: 'order[0]',
      message: '"order[0]" must be a number',
    });
  });

  it('says when the options are missing', async () => {
    const error = await failure(() => start().rotate().save());
    expect(error.message).toBe('"rotate" needs an object of options.');
  });

  it('sends back to split() and fromImages()', async () => {
    for (const name of ['split', 'fromImages']) {
      const error = await failure(() => start().op(name, {}));
      expect([error.code, error.message]).toEqual([
        'INVALID_ARGUMENT',
        `op() cannot run "${name}": use ${name}().`,
      ]);
    }
  });
});

const METHODS: [string, () => unknown][] = [
  ['save()', () => start().save({ incremantal: true })],
  ['toImages()', () => start().toImages({ incremantal: true })],
  ['toText()', () => start().toText({ incremantal: true })],
  ['extractImages()', () => start().extractImages({ incremantal: true })],
  ['info()', () => start().info({ incremantal: true })],
  ['saveAll()', () => start().split({ every: 1 }).saveAll({ incremantal: true })],
  ['pdf()', () => (pdf as Loose)(input, { incremantal: true }).info()],
  ['openDocument()', () => (openDocument as Loose)(input, { incremantal: true })],
  [
    'runRecipe()',
    () => (runRecipe as Loose)(start().toRecipe(), { inputs: {}, incremantal: true }),
  ],
];

describe('unknown options of methods', () => {
  it.each(METHODS)('are refused by %s', async (method, run) => {
    const error = await failure(run);
    expect([error.code, error.message]).toEqual([
      'INVALID_ARGUMENT',
      `Invalid options for ${method}: unknown option "incremantal".`,
    ]);
  });

  it('are refused by the methods of an open document', async () => {
    await using doc = await openDocument(input);
    const loose = doc as Loose;
    const page = (await doc.getPage(1)) as Loose;
    const calls: [string, () => unknown][] = [
      ['search()', () => loose.search('a', { page: 1 })],
      ['findPersonalData()', () => loose.findPersonalData(['email'], { page: 1 })],
      ['annotations()', () => loose.annotations({ page: 1 })],
      ['formFields()', () => loose.formFields({ page: 1 })],
      ['bookmarks()', () => loose.bookmarks({ page: 1 })],
      ['render()', () => page.render({ page: 1 })],
      ['text()', () => page.text({ page: 1 })],
    ];
    for (const [method, run] of calls) {
      expect((await failure(run)).message).toBe(
        `Invalid options for ${method}: unknown option "page".`,
      );
    }
  });

  it('leave options that are undefined alone', async () => {
    expect(await start().info({ signal: undefined, other: undefined })).toBeDefined();
  });
});

describe('error codes', () => {
  it('keep INVALID_RECIPE for recipes', async () => {
    const image = await failure(() => pdf(input).toImages({ dpi: -1 }));
    expect([image.code, image.message]).toEqual([
      'INVALID_ARGUMENT',
      'Invalid options for toImages(): "dpi" must be at least 1.',
    ]);
    const recipe = await failure(() => runRecipe({ version: 3 } as never, { inputs: {} }));
    expect([recipe.code, recipe.message]).toEqual([
      'INVALID_RECIPE',
      'Invalid recipe: "version" must be 1 or 2; "inputs" is missing; "steps" is missing; "output" is missing.',
    ]);
  });

  it('ask for the inputs of a recipe', async () => {
    const error = await failure(() => (runRecipe as Loose)(start().toRecipe()));
    expect([error.code, error.message]).toEqual([
      'INVALID_ARGUMENT',
      'runRecipe() needs "inputs": the file of each recipe input, by id.',
    ]);
  });

  it('name the setting at fault in configure() and fromImages()', async () => {
    expect((await failure(() => configure({ limits: { maxPages: 0 } }))).message).toBe(
      'Invalid configuration: "limits.maxPages" must be at least 1.',
    );
    const images = await failure(() => fromImages([input], { pageSiz: 'A4' } as never).save());
    expect(images.message).toBe('Invalid arguments for "fromImages": unknown option "pageSiz".');
  });

  it('never repeat a value, which may be a password', async () => {
    const recipe = {
      version: 2,
      inputs: [{ id: 'a', kind: 'pdf', password: ['hunter2'] }],
      steps: [],
      output: { kind: 'pdf' },
    };
    const error = await failure(() => runRecipe(recipe as never, { inputs: { a: input } }));
    expect(JSON.stringify([error.message, error.details])).not.toContain('hunter2');
    expect(error.message).toContain('"inputs[0].password"');
  });
});
