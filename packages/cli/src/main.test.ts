/**
 * Usage errors, through `main()` in this process (no file is read for them).
 */
import { describe, expect, it } from 'vitest';

import { type CliIo, main } from './index.ts';

async function run(...argv: string[]): Promise<{ code: number; out: string; err: string }> {
  let out = '';
  let err = '';
  const io: CliIo = {
    cwd: '/nonexistent',
    stdin: (async function* () {})(),
    stdout: { write: (chunk) => (out += String(chunk)) },
    stderr: { write: (chunk) => (err += chunk) },
    env: {},
  };
  const code = await main(argv, io);
  return { code, out, err };
}

describe('usage errors (exit code 2)', () => {
  it.each([
    [['merge', 'a.pdf', '-o', 'out.pdf'], 'at least two files'],
    [['merge', 'a.pdf', 'b.pdf'], 'Missing -o/--output'],
    [['merge', '-', '-', '-o', 'x.pdf'], 'Only one input can be read from stdin'],
    [['merge', 'a.pdf', 'b.pdf', '-o', 'x.pdf', '--colour'], "Unknown option '--colour'"],
    [['split', 'a.pdf', '-o', 'dir'], 'Choose one of'],
    [['split', 'a.pdf', '--every', '2', '--ranges', '1', '-o', 'dir'], 'Choose one of'],
    [['split', 'a.pdf', '--every', '0', '-o', 'dir'], '--every must be an integer'],
    [['split', 'a.pdf', '--every', '2', '--level', '2', '-o', 'dir'], '--level only applies'],
    [['split', 'a.pdf', '--max-bytes', 'lots', '-o', 'dir'], '--max-bytes must be a size'],
    [['rotate', 'a.pdf', '-o', 'x.pdf'], '--degrees must be'],
    [['rotate', 'a.pdf', 'b.pdf', '--degrees', '90', '-o', 'x.pdf'], 'one input file'],
    [['ocr', 'a.pdf', '-o', 'x.pdf'], 'Missing --language'],
    [['ocr', 'a.pdf', '--language', 'l'], 'Missing -o/--output'],
    [['ocr', '--language', 'l', '-o', 'x.pdf'], 'one input file'],
    [['ocr', '-', '--language', '-', '-o', 'x.pdf'], 'Only one input can be read from stdin'],
    [['ocr', 'a.pdf', '--language', 'l', '--dpi', 'high', '-o', 'x.pdf'], '--dpi must be'],
    [['protect', 'a.pdf', '-o', 'x.pdf'], 'Give --user-password, --owner-password or --deny'],
    [['protect', 'a.pdf', '--user-password', '', '-o', 'x.pdf'], '--user-password is empty'],
    [['protect', 'a.pdf', '--owner-password', '', '-o', 'x.pdf'], '--owner-password is empty'],
    [['protect', 'a.pdf', '--deny', 'copy,reading', '-o', 'x.pdf'], 'Unknown permission reading'],
    [['protect', 'a.pdf', '--user-password', 'pw'], 'Missing -o/--output'],
    [['unlock', '--password', 'pw', '-o', 'x.pdf'], 'one input file'],
    [['compress', 'a.pdf', '--level', 'extreme', '-o', 'x.pdf'], '--level must be'],
    [['compress', 'a.pdf', '--quality', '101', '-o', 'x.pdf'], '--quality must be at most 100'],
    [['grayscale', 'a.pdf', 'b.pdf', '-o', 'x.pdf'], 'one input file'],
    [['repair', 'a.pdf', 'b.pdf', '-o', 'x.pdf'], 'one input file'],
    [['text'], 'one input file'],
    [['images', 'a.pdf'], 'Missing -o/--output: the output directory'],
    [['images', 'a.pdf', '--format', 'gif', '-o', 'dir'], '--format must be'],
    [['images', 'a.pdf', '--extract', '--dpi', '300', '-o', 'dir'], 'do not apply to --extract'],
    [['info'], 'one input file'],
    [['verify'], 'one input file'],
    [['compare', 'a.pdf'], 'two input files'],
    [['compare', 'a.pdf', 'b.pdf', '--mode', 'sound'], '--mode must be'],
    [['compare', 'a.pdf', 'b.pdf', '--mode', 'text', '-o', 'dir'], 'needs the visual mode'],
    [['xfdf'], 'export or import'],
    [['xfdf', 'export'], 'one input file'],
    [['xfdf', 'export', 'a.pdf', '--keep-both'], 'options of xfdf import'],
    [['xfdf', 'import', 'a.pdf', '-o', 'x.pdf'], 'a PDF and an XFDF file'],
    [['xfdf', 'import', 'a.pdf', 'b.xfdf'], 'Missing -o/--output'],
    [['xfdf', 'import', 'a.pdf', 'b.xfdf', '--pages', '1', '-o', 'x.pdf'], 'options of xfdf'],
    [['xfdf', 'import', '-', '-', '-o', 'x.pdf'], 'can come from stdin'],
    [['run', 'r.json', '--input', 'oops'], '--input expects name=value'],
    [['run', 'r.json', '--secret', 'a=1', '--secret', 'a=2'], 'is given twice'],
  ])('%j', async (argv, message) => {
    const result = await run(...argv);
    expect(result.code).toBe(2);
    expect(result.err).toContain(message);
    expect(result.err).toContain('--help');
  });

  it('shows help for one command', async () => {
    const result = await run('help', 'split');
    expect([result.code, result.out]).toEqual([0, expect.stringContaining('--by-bookmarks')]);
  });
});
