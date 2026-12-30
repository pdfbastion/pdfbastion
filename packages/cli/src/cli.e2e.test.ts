/**
 * End-to-end: the built `pdfbastion` binary, run as a process on the test corpus.
 * Needs `pnpm build` first (CI builds before testing).
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { type DocumentInfo, fromImages, pdf, type Recipe } from '@pdfbastion/core';
import {
  CORPUS,
  corpusUrl,
  languageUrl,
  loadPdf,
  pageLabels,
  PERSONAL_DATA,
} from '@pdfbastion/test-utils';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const BIN = fileURLToPath(new URL('../dist/bin.js', import.meta.url));
const corpus = (name: string): string => fileURLToPath(corpusUrl(name));

interface Result {
  readonly code: number | null;
  readonly stdout: Buffer;
  readonly stderr: string;
}

let dir: string;

function cli(args: readonly string[], stdin?: Uint8Array): Promise<Result> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [BIN, ...args], { cwd: dir });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    child.stdout.on('data', (chunk: Buffer) => out.push(chunk));
    child.stderr.on('data', (chunk: Buffer) => err.push(chunk));
    child.on('error', reject);
    child.on('close', (code) => {
      resolve({ code, stdout: Buffer.concat(out), stderr: Buffer.concat(err).toString('utf8') });
    });
    child.stdin.end(stdin);
  });
}

async function infoOf(file: string, ...extra: string[]): Promise<DocumentInfo> {
  const result = await cli(['info', file, '--json', ...extra]);
  expect(result.stderr).toBe('');
  expect(result.code).toBe(0);
  return JSON.parse(result.stdout.toString('utf8')) as DocumentInfo;
}

const labels = async (file: string): Promise<string[]> =>
  pageLabels(await readFile(join(dir, file)));

beforeAll(async () => {
  if (!existsSync(BIN)) throw new Error('Build the CLI first: pnpm build');
  dir = await mkdtemp(join(tmpdir(), 'pdfbastion-cli-'));
});

afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

// Each command is a new Node process: slower than unit tests, especially on CI runners.
describe('pdfbastion (binary)', { timeout: 60_000 }, () => {
  it('prints help and version', async () => {
    const help = await cli(['--help']);
    expect(help.code).toBe(0);
    expect(help.stdout.toString()).toContain('Usage: pdfbastion <command>');
    const version = await cli(['--version']);
    expect(version.stdout.toString()).toMatch(/^\d+\.\d+\.\d+/);
    expect((await cli([])).code).toBe(2);
    const mergeHelp = await cli(['merge', '--help']);
    expect(mergeHelp.stdout.toString()).toContain('Usage: pdfbastion merge');
    const unknown = await cli(['frobnicate']);
    expect([unknown.code, unknown.stderr]).toEqual([2, expect.stringContaining('unknown command')]);
  });

  it('describes every corpus file', async () => {
    await Promise.all(
      Object.entries(CORPUS).map(async ([name, file]) => {
        const extra = file.password === undefined ? [] : ['--password', file.password];
        const info = await infoOf(corpus(name), ...extra);
        expect(info.pageCount, name).toBe(file.pageCount);
      }),
    );
    expect((await infoOf(corpus('javascript.pdf'))).hasJavaScript).toBe(true);
    expect((await infoOf(corpus('form.pdf'))).form).toEqual({ type: 'acroform', fieldCount: 2 });
    const encrypted = await infoOf(corpus('encrypted-aes256.pdf'), '--password', 'user');
    expect(encrypted.encryption).toEqual({ algorithm: 'aes-256', hasUserPassword: true });
    const text = await cli(['info', corpus('rotated.pdf')]);
    expect(text.stdout.toString()).toMatch(/Pages:\s+4/);
    expect(text.stdout.toString()).toContain('rotated 90°');
    const layers = await cli(['info', corpus('sensitive.pdf')]);
    expect(layers.stdout.toString()).toMatch(/Layer:.*\(hidden\)/);
    expect(await infoOf(corpus('sensitive.pdf'))).toHaveProperty('layers.0.visible');
    // Page labels are shown only when they are not 1, 2, 3…
    expect(layers.stdout.toString()).not.toContain('Page labels');
    const recipe: Recipe = {
      version: 2,
      inputs: [{ id: 'main', kind: 'pdf' }],
      steps: [{ op: 'setPageLabels', args: { ranges: [{ from: 1, style: 'lowerRoman' }] } }],
      output: { kind: 'pdf' },
    };
    await writeFile(join(dir, 'labels.json'), JSON.stringify(recipe));
    const main = `main=${corpus('rotated.pdf')}`;
    const run = await cli(['run', 'labels.json', '--input', main, '-o', 'labels.pdf']);
    expect(run.code, run.stderr).toBe(0);
    const labels = await cli(['info', 'labels.pdf']);
    expect(labels.stdout.toString()).toMatch(/Page labels:\s+i, ii, iii, iv\n/);
    expect(await infoOf('labels.pdf')).toHaveProperty('pageLabels', ['i', 'ii', 'iii', 'iv']);
  });

  it('saves an encrypted input without its encryption, only with --unlock', async () => {
    const locked = corpus('encrypted-aes256.pdf');
    const password = ['--password', 'user'];
    await writeFile(
      join(dir, 'empty.xfdf'),
      '<?xml version="1.0"?><xfdf xmlns="http://ns.adobe.com/xfdf/"><annots/></xfdf>',
    );
    const language = fileURLToPath(languageUrl('fra'));
    const commands = {
      merge: [locked, corpus('simple.pdf')],
      split: [locked, '--every', '10', '--name', 'part'],
      rotate: [locked, '--degrees', '90'],
      redact: [locked, '--text', 'nothing like this'],
      compress: [locked],
      grayscale: [locked],
      'remove-blank': [locked],
      repair: [locked],
      ocr: [locked, '--language', language],
      xfdf: ['import', locked, 'empty.xfdf'],
    };
    for (const [name, args] of Object.entries(commands)) {
      const output = name === 'split' ? 'unlocked' : `unlocked-${name}.pdf`;
      const refused = await cli([name, ...args, ...password, '-o', output]);
      expect(refused.code, name).toBe(1);
      expect(refused.stderr, name).toContain('error [ENCRYPTION_CHOICE_REQUIRED]');
      expect(refused.stderr, name).toContain('add --unlock');
      expect(existsSync(join(dir, output)), name).toBe(false);

      const done = await cli([name, ...args, ...password, '--unlock', '-o', output]);
      expect(done.code, `${name}: ${done.stderr}`).toBe(0);
      const file = name === 'split' ? join(output, 'part.pdf') : output;
      expect((await infoOf(file)).encryption, name).toBeNull();
    }

    // Never without a password, also when the file opens without one.
    for (const file of ['encrypted-aes256.pdf', 'owner-restricted.pdf']) {
      const guess = await cli([
        'rotate',
        corpus(file),
        '--degrees',
        '90',
        '--unlock',
        '-o',
        'x.pdf',
      ]);
      expect(guess.stderr).toContain('error [PASSWORD_REQUIRED]');
    }
    const exported = await cli(['xfdf', 'export', locked, ...password, '--unlock']);
    expect(exported.code).toBe(2);
  });

  it('protects and unlocks', async () => {
    const protect = (file: string, ...args: string[]): Promise<Result> =>
      cli(['protect', file, ...args]);
    const simple = corpus('simple.pdf');
    const deny = ['--deny', 'copy, print', '--deny', 'high-quality-print'];
    expect((await protect(simple, '--user-password', 'one', ...deny, '-o', 'p.pdf')).code).toBe(0);
    expect((await cli(['info', 'p.pdf'])).stderr).toContain('error [PASSWORD_REQUIRED]');
    expect((await infoOf('p.pdf', '--password', 'one')).encryption).toEqual({
      algorithm: 'aes-256',
      hasUserPassword: true,
    });

    // The password changes, and is never dropped by mistake.
    const current = ['--password', 'one'];
    const dropped = await protect('p.pdf', ...current, '--deny', 'copy', '-o', 'dropped.pdf');
    expect([dropped.code, dropped.stderr]).toEqual([2, expect.stringContaining('would not')]);
    expect(existsSync(join(dir, 'dropped.pdf'))).toBe(false);
    const changed = await protect('p.pdf', ...current, '--user-password', 'two', '-o', 'p2.pdf');
    expect(changed.code, changed.stderr).toBe(0);
    expect((await cli(['info', 'p2.pdf', ...current])).stderr).toContain('[WRONG_PASSWORD]');

    const guess = await cli(['unlock', 'p2.pdf', '-o', 'open.pdf']);
    expect([guess.code, guess.stderr]).toEqual([1, expect.stringContaining('PASSWORD_REQUIRED')]);
    expect((await cli(['unlock', 'p2.pdf', '--password', 'two', '-o', 'open.pdf'])).code).toBe(0);
    expect((await infoOf('open.pdf')).encryption).toBeNull();
    expect((await cli(['text', 'open.pdf'])).stdout.toString()).toContain('Page p3');

    // This one opens without a password: there is none to drop.
    const restricted = corpus('owner-restricted.pdf');
    const owner = ['--password', 'owner'];
    const again = await protect(restricted, ...owner, '--deny', 'modify', '-o', 'again.pdf');
    expect(again.code, again.stderr).toBe(0);
    expect((await infoOf('again.pdf')).encryption).toHaveProperty('hasUserPassword', false);
  });

  it('compresses, and says how much', async () => {
    const result = await cli([
      'compress',
      corpus('redaction.pdf'),
      '--level',
      'strong',
      '-o',
      'small.pdf',
    ]);
    expect([result.code, result.stdout.toString()]).toEqual([
      0,
      expect.stringMatching(/^Wrote small\.pdf \(\d+ KB, was \d+ KB\)\n$/),
    ]);
    const before = await readFile(corpus('redaction.pdf'));
    expect((await readFile(join(dir, 'small.pdf'))).length).toBeLessThan(before.length);
    const coarse = await cli(['compress', corpus('simple.pdf'), '--dpi', '5', '-o', 'x.pdf']);
    expect(coarse.stderr).toContain('error [INVALID_ARGUMENT]');
  });

  it('lists the blank pages, then removes them', async () => {
    const recipe = join(dir, 'blank.json');
    await writeFile(
      recipe,
      JSON.stringify({
        version: 2,
        inputs: [{ id: 'main', kind: 'pdf' }],
        steps: [{ op: 'insertBlank', args: { after: 1, count: 2 } }],
        output: { kind: 'pdf' },
      }),
    );
    const made = await cli([
      'run',
      recipe,
      '--input',
      `main=${corpus('simple.pdf')}`,
      '-o',
      'b.pdf',
    ]);
    expect([made.code, made.stderr]).toEqual([0, '']);
    expect((await cli(['remove-blank', 'b.pdf', '--list'])).stdout.toString()).toBe('2\n3\n');
    const result = await cli(['remove-blank', 'b.pdf', '-o', 'full.pdf']);
    expect([result.code, result.stdout.toString()]).toEqual([0, 'Wrote full.pdf\n']);
    expect((await infoOf('full.pdf')).pageCount).toBe(3);
  });

  it('turns a file to gray', async () => {
    const result = await cli(['grayscale', corpus('redaction.pdf'), '-o', 'gray.pdf']);
    expect([result.code, result.stdout.toString()]).toEqual([0, 'Wrote gray.pdf\n']);
    expect((await cli(['text', 'gray.pdf'])).stdout.toString()).toBe(
      (await cli(['text', corpus('redaction.pdf')])).stdout.toString(),
    );
  });

  it('repairs a cut file, with a warning', async () => {
    const whole = await readFile(corpus('simple.pdf'));
    await writeFile(join(dir, 'cut.pdf'), whole.subarray(0, Math.floor(whole.length * 0.9)));
    expect((await cli(['info', 'cut.pdf'])).code).toBe(1);
    const result = await cli(['repair', 'cut.pdf', '-o', 'repaired.pdf']);
    expect([result.code, result.stderr]).toEqual([
      0,
      expect.stringContaining('warning [REPAIR_INCOMPLETE]'),
    ]);
    expect((await infoOf('repaired.pdf')).pageCount).toBe(3);
  });

  it('gives the text as Markdown', async () => {
    await writeFile(join(dir, 'list.md'), '# Title\n\n- One\n- Two\n');
    await cli(['create', 'list.md', '-o', 'list.pdf']);
    const { stdout } = await cli(['text', 'list.pdf', '--markdown']);
    expect(stdout.toString()).toBe('# Title\n\n- One\n- Two\n');
    const both = await cli(['text', 'list.pdf', '--markdown', '--json']);
    expect(both.code).toBe(2);
  });

  it('reports what makes a document hard to read', async () => {
    const { stdout, stderr, code } = await cli(['accessibility', corpus('simple.pdf')]);
    expect([code, stderr]).toEqual([1, expect.stringContaining('ACCESSIBILITY_ISSUES')]);
    const text = stdout.toString();
    expect(text).toContain('Document  The document has no tags. [tags]\n');
    expect(text).toContain('Not checked, for lack of tags: texts of pictures, order of titles');
    expect(text).toContain('This is not a certificate');
    const json = await cli(['accessibility', corpus('simple.pdf'), '--json', '-o', 'report.json']);
    expect(json.code).toBe(1);
    expect(JSON.parse(await readFile(join(dir, 'report.json'), 'utf8'))).toMatchObject({
      issues: expect.arrayContaining([
        { rule: 'tags', message: 'The document has no tags.' },
      ]) as unknown,
    });
    expect((await cli(['accessibility'])).code).toBe(2);
  });

  it('writes tables as CSV and JSON', async () => {
    const source =
      '| Item | Price |\n| --- | --- |\n| Paper | 1,50 |\n| =1+1 | -2 |\n\nThen:\n\n| A | B | C |\n| --- | --- | --- |\n| 1 | 2 | 3 |\n';
    await writeFile(join(dir, 'prices.md'), source);
    await cli(['create', 'prices.md', '-o', 'prices.pdf']);
    const all = await cli(['tables', 'prices.pdf', '-o', 'csv']);
    expect([all.code, all.stdout.toString()]).toEqual([
      0,
      'Wrote csv/prices-table-1.csv\nWrote csv/prices-table-2.csv\n',
    ]);
    const first = await readFile(join(dir, 'csv/prices-table-1.csv'), 'utf8');
    expect(first).toBe('Item,Price\r\nPaper,"1,50"\r\n\'=1+1,-2\r\n');
    const one = ['tables', 'prices.pdf', '--table', '1', '--separator', 'semicolon'];
    const kept = await cli([...one, '--keep-formulas']);
    expect(kept.stdout.toString()).toBe('Item;Price\r\nPaper;1,50\r\n=1+1;-2\r\n');
    const json = await cli(['tables', 'prices.pdf', '--json']);
    expect(JSON.parse(json.stdout.toString())).toMatchObject([{ page: 1 }, { page: 1 }]);

    const missing = await cli(['tables', 'prices.pdf', '--table', '3']);
    expect([missing.code, missing.stderr]).toEqual([1, expect.stringContaining('2 tables were')]);
    const none = await cli(['tables', corpus('simple.pdf'), '-o', 'none']);
    expect([none.code, none.stdout.toString()]).toEqual([0, 'No table in these pages.\n']);
    for (const args of [[], ['--separator', 'dot', '--json'], ['--separator', 'dot', '-o', 'x']]) {
      expect((await cli(['tables', 'prices.pdf', ...args])).code).toBe(2);
    }
  });

  it('prints text', async () => {
    const all = await cli(['text', corpus('simple.pdf')]);
    expect([all.code, all.stdout.toString()]).toEqual([0, 'Page p1\fPage p2\fPage p3\n']);
    const args = ['text', corpus('encrypted-aes256.pdf'), '--password', 'user', '--json'];
    const json = await cli([...args, '--pages', '1', '-o', 'text.json']);
    expect(json.stdout.toString()).toBe('Wrote text.json\n');
    const runs = JSON.parse(await readFile(join(dir, 'text.json'), 'utf8')) as unknown[];
    expect(runs[0]).toMatchObject({ page: 1, text: expect.any(String) as string });
  });

  it('turns pages into images, and takes out the images of a PDF', async () => {
    const simple = corpus('simple.pdf');
    const draw = (...args: string[]): Promise<Result> => cli(['images', simple, ...args]);
    expect((await draw('--dpi', '20', '-o', 'drawn')).code).toBe(0);
    expect((await readdir(join(dir, 'drawn'))).sort()).toEqual(
      [1, 2, 3].map((page) => `simple-${page}.png`),
    );
    const jpeg = await draw('--format', 'jpg', '--quality', '50', '--pages', 'last', '-o', 'drawn');
    expect(jpeg.stdout.toString()).toBe(`Wrote ${join('drawn', 'simple-3.jpg')}\n`);
    const again = await draw('--dpi', '20', '-o', 'drawn');
    expect([again.code, again.stderr]).toEqual([1, expect.stringContaining('[OUTPUT_EXISTS]')]);
    const stdin = await cli(
      ['images', '-', '--pages', '2', '--dpi', '20', '-o', 'piped'],
      await readFile(simple),
    );
    expect(stdin.stdout.toString()).toBe(`Wrote ${join('piped', 'page-2.png')}\n`);

    const extract = (name: string): Promise<Result> =>
      cli(['images', corpus(name), '--extract', '-o', 'inside']);
    expect((await extract('form.pdf')).stdout.toString()).toBe('No image in these pages.\n');
    expect(existsSync(join(dir, 'inside'))).toBe(false);
    expect((await extract('redaction.pdf')).code).toBe(0);
    expect(await readdir(join(dir, 'inside'))).toEqual(['page-1-image-1.png']);
  });

  it('fails with the library error code and exit code 1', async () => {
    const result = await cli(['info', corpus('encrypted-aes256.pdf')]);
    expect(result.code).toBe(1);
    expect(result.stderr).toContain('error [PASSWORD_REQUIRED]');
    const wrong = await cli(['info', corpus('encrypted-aes256.pdf'), '--password', 'nope']);
    expect(wrong.stderr).toContain('error [WRONG_PASSWORD]');
    const missing = await cli(['info', 'missing.pdf']);
    expect([missing.code, missing.stderr]).toEqual([
      1,
      expect.stringContaining('error [INPUT_NOT_FOUND]'),
    ]);
    const outOfRange = await cli([
      'rotate',
      corpus('simple.pdf'),
      '--degrees',
      '90',
      '--pages',
      '9',
      '-o',
      'x.pdf',
    ]);
    expect(outOfRange.stderr).toContain('error [PAGE_OUT_OF_RANGE]');
    expect(existsSync(join(dir, 'x.pdf'))).toBe(false);
  });

  it('verifies signatures, with an exit code for scripts', async () => {
    const signed = (name: string): string =>
      fileURLToPath(new URL(`../../../test-corpus/signed/${name}`, import.meta.url));
    const valid = await cli(['verify', signed('rsa.pdf'), '--trust', signed('root.pem')]);
    expect([valid.code, valid.stderr]).toEqual([0, '']);
    expect(valid.stdout.toString()).toMatch(/Status:\s+valid[\s\S]+Trusted:\s+yes/);

    const changed = await cli(['verify', signed('two-signatures.pdf'), '--json']);
    expect([changed.code, changed.stderr]).toEqual([
      1,
      expect.stringContaining('error [SIGNATURES_NOT_VALID]: 1 of 2'),
    ]);
    const reports = JSON.parse(changed.stdout.toString()) as { status: string }[];
    expect(reports.map((report) => report.status)).toEqual(['unknown', 'valid']);

    const unsigned = await cli(['verify', corpus('simple.pdf')]);
    expect([unsigned.code, unsigned.stdout.toString()]).toEqual([1, 'No digital signature.\n']);
    expect(unsigned.stderr).toContain('error [NOT_SIGNED]');
  });

  it('creates a PDF from Markdown, with the images of its folder only', async () => {
    const image = (await pdf(corpus('simple.pdf')).toImages({ pages: [1], dpi: 20 }))[0];
    await mkdir(join(dir, 'notes'));
    for (const path of ['notes/inside.png', 'outside.png']) {
      await writeFile(join(dir, path), image?.bytes ?? new Uint8Array());
    }
    await symlink(join(dir, 'outside.png'), join(dir, 'notes/link.png'));
    const absolute = join(dir, 'outside.png');
    const text = `# Notes\n\n![a](inside.png)\n\n![b](../outside.png)\n\n![c](link.png)\n\n![d](${absolute})\n`;
    await writeFile(join(dir, 'notes/notes.md'), text);
    const made = await cli(['create', 'notes/notes.md', '-o', 'notes.pdf']);
    expect([made.code, made.stdout.toString()]).toEqual([0, 'Wrote notes.pdf\n']);
    expect(made.stderr).toContain('[IMAGE_NOT_INCLUDED]');
    const result = pdf(join(dir, 'notes.pdf'));
    expect(await result.extractImages()).toHaveLength(1);
    expect(await result.toText()).toMatch(/Notes[\s\S]+\[b\][\s\S]+\[c\][\s\S]+\[d\]/);
  });

  it('creates a PDF from an SVG drawing', async () => {
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"><text y="50">Plan</text><image href="../outside.png" width="9" height="9"/></svg>';
    await mkdir(join(dir, 'drawings'));
    await writeFile(join(dir, 'drawings/plan.svg'), svg);
    const made = await cli(['create', 'drawings/plan.svg', '-o', 'plan.pdf']);
    expect([made.code, made.stdout.toString()]).toEqual([0, 'Wrote plan.pdf\n']);
    expect(made.stderr).toContain('[IMAGE_NOT_INCLUDED]');
    const result = pdf(join(dir, 'plan.pdf'));
    expect(await result.toText()).toBe('Plan');
    expect((await result.info()).pages[0]).toMatchObject({ width: 150, height: 75 });
    const wrong = await cli(['create', 'drawings/plan.svg', '--font-size', '9', '-o', 'x.pdf']);
    expect([wrong.code, wrong.stderr]).toEqual([2, expect.stringContaining('not for SVG')]);
  });

  it('creates a PDF from text, through a pipe', async () => {
    const options = ['--format', 'text', '--page-size', '400x300', '--font', 'courier'];
    const made = await cli(
      ['create', '-', ...options, '-o', '-'],
      new TextEncoder().encode('Hello\fSecond page'),
    );
    expect(made.code).toBe(0);
    const { pages, pageCount } = await pdf(new Uint8Array(made.stdout)).info();
    expect([pageCount, pages[0]]).toEqual([2, expect.objectContaining({ width: 400 })]);

    await writeFile(join(dir, 'greek.txt'), 'Ω');
    const missing = await cli(['create', 'greek.txt', '-o', 'greek.pdf']);
    expect([missing.code, missing.stderr]).toEqual([1, expect.stringContaining('U+03A9')]);
    const replaced = await cli(['create', 'greek.txt', '--replace-missing', '-o', 'greek.pdf']);
    expect([replaced.code, replaced.stderr]).toEqual([
      0,
      expect.stringContaining('[CHARACTERS_REPLACED]'),
    ]);
    for (const [args, message] of [
      [['notes.doc'], 'Give --format'],
      [['a.md', '--font', 'Courier'], 'must be a font file'],
      [['a.md', '--page-size', 'B5'], '--page-size'],
      [['a.md', '--margin', 'x'], '--margin'],
    ] as const) {
      const wrong = await cli(['create', ...args, '-o', 'x.pdf']);
      expect([wrong.code, wrong.stderr]).toEqual([2, expect.stringContaining(message)]);
    }
  });

  it('signs a file, checked by verify', async () => {
    const signer = (name: string): string =>
      fileURLToPath(new URL(`../../../test-corpus/signers/${name}`, import.meta.url));
    await writeFile(join(dir, 'password.txt'), 'secret\n');
    const key = ['--p12', signer('rsa.p12'), '--p12-password-file', 'password.txt'];
    const first = await cli([
      'sign', corpus('simple.pdf'), ...key, '--reason', 'I approve', '--location', 'Paris',
      '--text', 'Ann Smith', '--area', '1:60,80,200,50', '-o', 'signed.pdf',
    ]); /* prettier-ignore */
    expect([first.code, first.stderr]).toEqual([0, '']);
    expect(first.stdout.toString()).toBe('Wrote signed.pdf\n');
    const checked = await cli(['verify', 'signed.pdf', '--trust', signer('root.pem')]);
    expect(checked.code).toBe(0);
    expect(checked.stdout.toString()).toMatch(/Signer:\s+CN=Ann Smith[\s\S]+Reason:\s+I approve/);

    // A second one, through a pipe.
    const other = ['--p12', signer('p256.p12'), '--p12-password', 'secret', '--field', 'second'];
    const second = await cli(
      ['sign', '-', ...other, '-o', '-'],
      await readFile(join(dir, 'signed.pdf')),
    );
    expect(second.code).toBe(0);
    await writeFile(join(dir, 'twice.pdf'), second.stdout);
    const both = await cli(['verify', 'twice.pdf', '--json']);
    const reports = JSON.parse(both.stdout.toString()) as { field: string; intact: boolean }[];
    expect(reports.map(({ field, intact }) => [field, intact])).toEqual([
      ['Signature1', true],
      ['second', true],
    ]);
  });

  it('refuses to sign without what it needs', async () => {
    const file = corpus('simple.pdf');
    const p12 = fileURLToPath(new URL('../../../test-corpus/signers/rsa.p12', import.meta.url));
    const wrong = await cli(['sign', file, '--p12', p12, '--p12-password', 'no', '-o', 'no.pdf']);
    expect([wrong.code, wrong.stderr]).toEqual([
      1,
      expect.stringContaining('error [WRONG_PASSWORD]'),
    ]);
    expect(existsSync(join(dir, 'no.pdf'))).toBe(false);
    for (const [options, message] of [
      [[], 'Missing --p12'],
      [['--p12', p12, '--area', '1:1,1,9,9'], '--area needs'],
      [['--p12', p12, '--text', 'A', '--image', 'a.png'], 'not both'],
      [['--p12', p12, '--text', 'A', '--area', '1,1'], 'must look like'],
      [['--p12', '-', '--p12-password-file', '-'], 'Only one input'],
    ] as const) {
      const result = await cli(['sign', file, ...options, '-o', 'no.pdf']);
      expect([result.code, result.stderr]).toEqual([2, expect.stringContaining(message)]);
    }
  });

  it('compares two files, with an exit code for scripts', async () => {
    const same = await cli(['compare', corpus('simple.pdf'), corpus('simple.pdf')]);
    expect([same.code, same.stdout.toString()]).toEqual([
      0,
      'No difference (3 page(s) compared).\n',
    ]);

    const files = [corpus('simple.pdf'), corpus('form.pdf')];
    const text = await cli(['compare', ...files, '--pages', '1', '-o', 'differences']);
    expect(text.code).toBe(1);
    expect(text.stdout.toString()).toMatch(/Page 1: changed\n {2}[\d.]+% of the page/);
    expect(text.stderr).toContain('error [FILES_DIFFER]: 1 of 1 page(s) differ.');
    expect(await readdir(join(dir, 'differences'))).toEqual(['page-1.png']);

    const json = await cli(['compare', ...files, '--json']);
    const { pages } = JSON.parse(json.stdout.toString()) as { pages: Record<string, unknown>[] };
    expect(pages.map((page) => page['status'])).toContain('removed');
    expect(pages.every((page) => !('image' in page))).toBe(true);
  });

  it('merges files in order, strips JavaScript, and never overwrites without --force', async () => {
    const args = [
      'merge',
      corpus('simple.pdf'),
      corpus('rotated.pdf'),
      corpus('javascript.pdf'),
      '-o',
      'merged.pdf',
    ];
    const result = await cli(args);
    expect([result.code, result.stdout.toString()]).toEqual([0, 'Wrote merged.pdf\n']);
    expect(await labels('merged.pdf')).toEqual(['p1', 'p2', 'p3', 'p1', 'p2', 'p3', 'p4', 'p1']);
    expect((await infoOf('merged.pdf')).hasJavaScript).toBe(false);

    const before = await readFile(join(dir, 'merged.pdf'));
    const again = await cli(args);
    expect([again.code, again.stderr]).toEqual([1, expect.stringContaining('[OUTPUT_EXISTS]')]);
    expect(await readFile(join(dir, 'merged.pdf'))).toEqual(before);
    expect((await cli([...args, '--force', '--quiet'])).stdout.toString()).toBe('');
  });

  it('merges keeping the form fields of every input', async () => {
    expect(
      (await cli(['merge', corpus('form.pdf'), corpus('simple.pdf'), '-o', 'form.pdf'])).code,
    ).toBe(0);
    expect((await infoOf('form.pdf')).form).toEqual({ type: 'acroform', fieldCount: 2 });
  });

  it('splits by page count, ranges, size and bookmarks', async () => {
    const every = await cli(['split', corpus('many-pages.pdf'), '--every', '50', '-o', 'every']);
    expect(every.code).toBe(0);
    const files = (await readdir(join(dir, 'every'))).sort();
    expect(files).toEqual(['many-pages-1.pdf', 'many-pages-2.pdf', 'many-pages-3.pdf']);
    const counts = await Promise.all(
      files.map(async (f) => (await loadPdf(await readFile(join(dir, 'every', f)))).getPageCount()),
    );
    expect(counts).toEqual([50, 50, 20]);

    const ranges = await cli([
      'split',
      corpus('simple.pdf'),
      '--ranges',
      '1-2',
      '--ranges',
      'last',
      '--name',
      'part-{from}-{to}',
      '-o',
      'ranges',
    ]);
    expect(ranges.code).toBe(0);
    expect((await readdir(join(dir, 'ranges'))).sort()).toEqual(['part-1-2.pdf', 'part-3-3.pdf']);
    expect(await labels('ranges/part-1-2.pdf')).toEqual(['p1', 'p2']);

    const bookmarks = await cli([
      'split',
      corpus('bookmarks.pdf'),
      '--by-bookmarks',
      '-o',
      'chapters',
    ]);
    expect(bookmarks.code).toBe(0);
    const chapters = (await readdir(join(dir, 'chapters'))).sort();
    expect(await Promise.all(chapters.map((f) => labels(`chapters/${f}`)))).toEqual([
      ['p1', 'p2'],
      ['p3', 'p4'],
      ['p5', 'p6'],
    ]);

    const sized = await cli([
      'split',
      corpus('many-pages.pdf'),
      '--max-bytes',
      '20k',
      '-o',
      'sized',
    ]);
    expect(sized.code).toBe(0);
    for (const f of await readdir(join(dir, 'sized'))) {
      expect((await readFile(join(dir, 'sized', f))).length).toBeLessThanOrEqual(20 * 1024);
    }
  });

  it('rotates selected pages', async () => {
    const result = await cli([
      'rotate',
      corpus('rotated.pdf'),
      '--degrees',
      '90',
      '--pages',
      'even',
      '-o',
      'turned.pdf',
    ]);
    expect(result.code).toBe(0);
    expect((await infoOf('turned.pdf')).pages.map((p) => p.rotation)).toEqual([0, 180, 180, 0]);
    const back = await cli([
      'rotate',
      'turned.pdf',
      '--degrees',
      '-90',
      '--pages',
      '2, 4',
      '-o',
      'back.pdf',
    ]);
    expect(back.code).toBe(0);
    expect((await infoOf('back.pdf')).pages.map((p) => p.rotation)).toEqual([0, 90, 180, 270]);
  });

  it('redacts personal data, text, patterns and areas', async () => {
    const result = await cli([
      'redact',
      corpus('personal-data.pdf'),
      '--detect',
      'email,iban',
      '--detect',
      'credit-card',
      '--text',
      'jane doe',
      '--pattern',
      '/\\d{2}\\/\\d{2}\\/1985/',
      '--area',
      '1:60,100,400,30',
      '--overlay',
      '[REDACTED]',
      '-o',
      'redacted.pdf',
    ]);
    expect(result.code).toBe(0);
    expect(result.stderr.toString()).toContain('REDACTED_OUTSIDE_PAGES');
    const text = await pdf(await readFile(join(dir, 'redacted.pdf'))).toText();
    for (const value of [
      PERSONAL_DATA.found.email,
      PERSONAL_DATA.found.iban,
      PERSONAL_DATA.found['credit-card'],
      PERSONAL_DATA.found['date-of-birth'],
      PERSONAL_DATA.found.phone,
      'Jane Doe',
    ]) {
      expect(text).not.toContain(value);
    }
    expect(text).toContain(PERSONAL_DATA.found['fr-nir']);
    expect(text).toContain('[REDACTED]');

    const unknown = await cli([
      'redact',
      corpus('simple.pdf'),
      '--detect',
      'passport',
      '-o',
      'x.pdf',
    ]);
    expect(unknown.code).toBe(2);
    expect(unknown.stderr.toString()).toContain('Unknown detector passport');
    const nothing = await cli(['redact', corpus('simple.pdf'), '-o', 'x.pdf']);
    expect(nothing.code).toBe(2);
    const badArea = await cli(['redact', corpus('simple.pdf'), '--area', '1:10,20', '-o', 'x.pdf']);
    expect(badArea.code).toBe(2);
  });

  it('reads stdin and writes stdout with -', async () => {
    const input = await readFile(corpus('simple.pdf'));
    const rotated = await cli(['rotate', '-', '--degrees', '180', '-o', '-'], input);
    expect(rotated.code).toBe(0);
    expect(rotated.stdout.subarray(0, 5).toString()).toBe('%PDF-');
    const info = await cli(['info', '-', '--json'], rotated.stdout);
    expect(
      (JSON.parse(info.stdout.toString()) as DocumentInfo).pages.map((p) => p.rotation),
    ).toEqual([180, 180, 180]);
  });

  it('runs a recipe saved by version 0.4', async () => {
    const old = {
      version: 1,
      inputs: [{ id: 'main', kind: 'pdf' }],
      steps: [{ op: 'extract', args: { pages: [2] } }],
      output: { kind: 'info' },
    };
    await writeFile(join(dir, 'old.json'), JSON.stringify(old));
    const ran = await cli(['run', 'old.json', '--input', `main=${corpus('rotated.pdf')}`]);
    expect([ran.code, ran.stderr]).toEqual([0, '']);
    expect(JSON.parse(ran.stdout.toString())).toMatchObject({ pageCount: 1 });
  });

  it('runs recipes with every output kind', async () => {
    const write = async (name: string, recipe: Recipe): Promise<string> => {
      await writeFile(join(dir, name), JSON.stringify(recipe));
      return name;
    };
    const pdfRecipe = await write('pdf.json', {
      version: 2,
      inputs: [
        { id: 'contract', kind: 'pdf' },
        { id: 'annex', kind: 'pdf' },
      ],
      steps: [
        { op: 'merge', args: { inputs: [{ $input: 'annex' }] } },
        { op: 'removePages', args: { pages: '1' } },
      ],
      output: { kind: 'pdf' },
    });
    const ran = await cli([
      'run',
      pdfRecipe,
      '--input',
      `contract=${corpus('simple.pdf')}`,
      '--input',
      `annex=${corpus('rotated.pdf')}`,
      '-o',
      'recipe.pdf',
    ]);
    expect([ran.code, ran.stderr]).toEqual([0, '']);
    expect(await labels('recipe.pdf')).toEqual(['p2', 'p3', 'p1', 'p2', 'p3', 'p4']);

    const splitRecipe = await write('split.json', {
      version: 2,
      inputs: [{ id: 'doc', kind: 'pdf' }],
      steps: [{ op: 'split', args: { every: 2 } }],
      output: { kind: 'pdfs' },
    });
    expect(
      (
        await cli([
          'run',
          splitRecipe,
          '--input',
          `doc=${corpus('bookmarks.pdf')}`,
          '-o',
          'recipe-parts',
        ])
      ).code,
    ).toBe(0);
    expect(await readdir(join(dir, 'recipe-parts'))).toHaveLength(3);

    const imagesRecipe = await write('thumbs.json', {
      version: 2,
      inputs: [{ id: 'doc', kind: 'pdf' }],
      steps: [],
      output: { kind: 'images', options: { dpi: 10, format: 'jpeg' } },
    });
    expect(
      (await cli(['run', imagesRecipe, '--input', `doc=${corpus('simple.pdf')}`, '-o', 'thumbs']))
        .code,
    ).toBe(0);
    expect((await readdir(join(dir, 'thumbs'))).sort()).toEqual([
      'thumbs-1.jpg',
      'thumbs-2.jpg',
      'thumbs-3.jpg',
    ]);

    const infoRecipe = await write('info.json', {
      version: 2,
      inputs: [{ id: 'doc', kind: 'pdf', password: { $secret: 'pw' } }],
      steps: [],
      output: { kind: 'info' },
    });
    const info = await cli([
      'run',
      infoRecipe,
      '--input',
      `doc=${corpus('encrypted-aes256.pdf')}`,
      '--secret',
      'pw=user',
    ]);
    expect((JSON.parse(info.stdout.toString()) as DocumentInfo).pageCount).toBe(2);

    const missing = await cli(['run', infoRecipe]);
    expect([missing.code, missing.stderr]).toEqual([
      2,
      expect.stringContaining('Missing --input for "doc"'),
    ]);
    const noSecret = await cli([
      'run',
      infoRecipe,
      '--input',
      `doc=${corpus('encrypted-aes256.pdf')}`,
    ]);
    expect([noSecret.code, noSecret.stderr]).toEqual([1, expect.stringContaining('secret "pw"')]);
    await writeFile(join(dir, 'broken.json'), '{ "version": 1, ');
    const broken = await cli(['run', 'broken.json']);
    expect([broken.code, broken.stderr]).toEqual([1, expect.stringContaining('[INVALID_RECIPE]')]);
  });

  it('runs recipes that use the plugin operations and the content operations', async () => {
    await writeFile(
      join(dir, 'fill.json'),
      JSON.stringify({
        version: 2,
        inputs: [{ id: 'form', kind: 'pdf' }],
        steps: [
          { op: 'fillForm', args: { values: { name: 'Ann', agree: true }, flatten: true } },
          { op: 'watermark', args: { text: 'COPY' } },
          {
            op: 'addAnnotations',
            args: { annotations: [{ type: 'note', page: 1, at: { x: 10, y: 10 }, text: 'Check' }] },
          },
          { op: 'compress', args: { level: 'strong' } },
        ],
        output: { kind: 'pdf' },
      } satisfies Recipe),
    );
    const ran = await cli([
      'run',
      'fill.json',
      '--input',
      `form=${corpus('form-fields.pdf')}`,
      '-o',
      'filled.pdf',
    ]);
    expect([ran.code, ran.stderr]).toEqual([0, '']);
    const filled = await loadPdf(await readFile(join(dir, 'filled.pdf')));
    expect(filled.getForm().getFields()).toEqual([]);
    expect(filled.getPage(0).node.Annots()?.size()).toBe(1);
  });

  it('runs recipes that repair a file and extract its text', async () => {
    await writeFile(
      join(dir, 'text.json'),
      JSON.stringify({
        version: 2,
        inputs: [{ id: 'doc', kind: 'pdf' }],
        steps: [{ op: 'repair', args: {} }],
        output: { kind: 'text', options: { pages: [1, 2] } },
      } satisfies Recipe),
    );
    const ran = await cli(['run', 'text.json', '--input', `doc=${corpus('rotated.pdf')}`]);
    expect([ran.code, ran.stderr]).toEqual([0, '']);
    expect(ran.stdout.toString()).toBe('Page p1, /Rotate 0\fPage p2, /Rotate 90');
  });

  it('runs recipes that sanitize, protect and extract images', async () => {
    await writeFile(
      join(dir, 'secure.json'),
      JSON.stringify({
        version: 2,
        inputs: [{ id: 'doc', kind: 'pdf' }],
        steps: [
          { op: 'sanitize', args: {} },
          { op: 'protect', args: { userPassword: { $secret: 'pw' } } },
        ],
        output: { kind: 'pdf' },
      } satisfies Recipe),
    );
    const ran = await cli([
      'run',
      'secure.json',
      '--input',
      `doc=${corpus('sensitive.pdf')}`,
      '--secret',
      'pw=s3cret',
      '-o',
      'secure.pdf',
    ]);
    expect([ran.code, ran.stderr]).toEqual([0, '']);
    const secured = await readFile(join(dir, 'secure.pdf'));
    await expect(loadPdf(secured)).rejects.toThrow();
    expect((await loadPdf(secured, 's3cret')).getPageCount()).toBe(1);

    await writeFile(
      join(dir, 'images.json'),
      JSON.stringify({
        version: 2,
        inputs: [{ id: 'doc', kind: 'pdf' }],
        steps: [],
        output: { kind: 'imageFiles' },
      } satisfies Recipe),
    );
    const extracted = await cli([
      'run',
      'images.json',
      '--input',
      `doc=${corpus('sensitive.pdf')}`,
      '-o',
      'images',
    ]);
    expect([extracted.code, extracted.stderr]).toEqual([0, '']);
  });

  it('exports annotations to XFDF and imports them', async () => {
    const xml =
      '<xfdf><annots><text page="0" rect="10,10,30,30" name="a"><contents>Café</contents></text></annots></xfdf>';
    await writeFile(join(dir, 'in.xfdf'), xml);
    const source = corpus('sensitive.pdf');
    const imported = await cli(['xfdf', 'import', source, 'in.xfdf', '-o', 'commented.pdf']);
    expect([imported.code, imported.stderr]).toEqual([0, expect.any(String)]);
    const exported = await cli(['xfdf', 'export', 'commented.pdf', '--type', 'note']);
    expect([exported.code, exported.stderr]).toEqual([0, '']);
    expect(exported.stdout.toString('utf8')).toContain('<contents>Café</contents>');

    const piped = await cli(
      ['xfdf', 'import', source, '-', '-o', 'piped.pdf', '-q'],
      new TextEncoder().encode(xml),
    );
    // `-q` hides the progress, not the warnings.
    expect([piped.code, piped.stderr]).toEqual([
      0,
      expect.stringMatching(/^pdfbastion: warning \[JAVASCRIPT_REMOVED\].*\n$/),
    ]);
  });

  it('reads the text of scans', async () => {
    const french = fileURLToPath(languageUrl('fra'));
    if (!existsSync(french)) throw new Error('Run `pnpm ocr:languages` first.');
    // A page turned into a picture.
    const source = await pdf(await readFile(corpus('simple.pdf')))
      .extractPages('1')
      .save();
    const words = (await pdf(source).toText()).trim().split(/\s+/);
    const [image] = await pdf(source).toImages({ dpi: 200 });
    await writeFile(
      join(dir, 'scan.pdf'),
      await fromImages([image?.bytes ?? new Uint8Array()]).save(),
    );
    expect((await pdf(await readFile(join(dir, 'scan.pdf'))).toText()).trim()).toBe('');

    const read = await cli(['ocr', 'scan.pdf', '--language', french, '-o', 'read.pdf']);
    expect([read.code, read.stderr, read.stdout.toString()]).toEqual([0, '', 'Wrote read.pdf\n']);
    const text = await pdf(await readFile(join(dir, 'read.pdf'))).toText();
    for (const word of words) expect(text).toContain(word);

    const again = await cli(['ocr', 'read.pdf', '--language', french, '-o', '-']);
    expect([again.code, again.stderr]).toEqual([0, expect.stringContaining('OCR_PAGE_SKIPPED')]);
    const forced = ['--pages-with-text', '--pages', '1', '--dpi', '200'];
    const all = await cli(['ocr', 'read.pdf', '--language', french, ...forced, '-o', 'all.pdf']);
    expect([all.code, all.stderr]).toEqual([0, expect.stringContaining('OCR_NO_TEXT')]);

    const recipe = pdf(source).ocr({ language: new Uint8Array() }).toRecipe();
    await writeFile(join(dir, 'ocr.json'), JSON.stringify(recipe));
    const files = ['scan.pdf', french];
    const inputs = recipe.inputs.flatMap(({ id }, i) => ['--input', `${id}=${files[i] ?? ''}`]);
    const ran = await cli(['run', 'ocr.json', ...inputs, '-o', 'ran.pdf']);
    expect([ran.code, ran.stderr]).toEqual([0, '']);
    expect(await pdf(await readFile(join(dir, 'ran.pdf'))).toText()).toBe(text);
  });

  it('writes linearized files', async () => {
    const source = corpus('simple.pdf');
    const runs = [
      ['merge', source, source],
      ['rotate', source, '--degrees', '90'],
      ['redact', source, '--text', 'page'],
    ];
    for (const args of runs) {
      const name = `linear-${args[0] ?? ''}.pdf`;
      const result = await cli([...args, '--linearize', '-q', '-o', name]);
      expect([args[0], result.code]).toEqual([args[0], 0]);
      const bytes = await readFile(join(dir, name));
      expect(bytes.subarray(0, 200).toString('latin1')).toContain('/Linearized 1');
      expect((await loadPdf(bytes)).getPageCount()).toBeGreaterThan(0);
    }
  });
});
