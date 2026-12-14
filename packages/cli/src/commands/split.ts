import { parseArgs } from 'node:util';

import type { SplitOptions } from '@pdfbastion/core';

import { byteSize, COMMON_OPTIONS, integer, requireOutput, usage } from '../args.ts';
import type { Command } from '../context.ts';
import { input, UsageError, writeAll } from '../io.ts';
import { ENCRYPTION_OPTIONS, open } from '../open.ts';

/** @internal */
export const split: Command = {
  name: 'split',
  summary: 'Split a PDF into several files',
  help: `Usage: pdfbastion split <in.pdf> (--every <n> | --ranges <pages>… | --max-bytes <size> | --by-bookmarks) -o <dir>

Writes the parts into a directory (created when missing).

Options (one way to split):
      --every <n>          Parts of n pages
      --ranges <pages>     One part per range; repeat it: --ranges 1-3 --ranges 4-last
      --max-bytes <size>   Parts of at most this size: 500k, 2M…
      --by-bookmarks       One part per bookmark
      --level <n>          Bookmark level for --by-bookmarks (default 1)

Options:
  -o, --output <dir>       Output directory
      --name <template>    Part file name: {name}, {index}, {from}, {to} (default "{name}-{index}")
      --password <pw>      Password of the input
      --unlock             Save the result without the encryption of the input
  -f, --force              Replace existing files
  -q, --quiet              Print nothing on success
  -h, --help               Show this help`,
  async run(args, context) {
    const { values, positionals } = usage(() =>
      parseArgs({
        args: [...args],
        options: {
          ...COMMON_OPTIONS,
          every: { type: 'string' },
          ranges: { type: 'string', multiple: true },
          'max-bytes': { type: 'string' },
          'by-bookmarks': { type: 'boolean' },
          level: { type: 'string' },
          name: { type: 'string' },
          ...ENCRYPTION_OPTIONS,
        },
        allowPositionals: true,
        strict: true,
      }),
    );
    const output = requireOutput(values.output, 'the output directory');
    if (positionals.length !== 1) throw new UsageError('split takes one input file.');
    const modes = [
      values.every !== undefined,
      values.ranges !== undefined,
      values['max-bytes'] !== undefined,
      values['by-bookmarks'] === true,
    ].filter(Boolean).length;
    if (modes !== 1) {
      throw new UsageError('Choose one of --every, --ranges, --max-bytes or --by-bookmarks.');
    }
    if (values.level !== undefined && values['by-bookmarks'] !== true) {
      throw new UsageError('--level only applies to --by-bookmarks.');
    }
    let how: SplitOptions;
    if (values.every !== undefined) how = { every: integer('every', values.every) };
    else if (values.ranges !== undefined) how = { ranges: values.ranges };
    else if (values['max-bytes'] !== undefined) {
      how = { maxBytes: byteSize('max-bytes', values['max-bytes']) };
    } else {
      how = {
        byBookmarks: values.level === undefined ? {} : { level: integer('level', values.level) },
      };
    }
    const ctx = context(values.quiet === true);
    const source = positionals[0] ?? '';
    const files = await open(await input(ctx.io, source), values)
      .split({
        ...how,
        ...(values.name === undefined ? {} : { fileName: values.name }),
      })
      .saveAll({ onWarning: ctx.onWarning });
    const written = await writeAll(ctx.io, output, files, values.force === true);
    for (const path of written) ctx.report(`Wrote ${path}`);
  },
};
