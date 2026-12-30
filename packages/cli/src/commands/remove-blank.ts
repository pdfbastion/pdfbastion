import { parseArgs } from 'node:util';

import { openDocument } from '@pdfbastion/core';

import { COMMON_OPTIONS, requireOutput, usage } from '../args.ts';
import type { Command } from '../context.ts';
import { input, UsageError, writeOutput } from '../io.ts';
import { ENCRYPTION_OPTIONS, open } from '../open.ts';

/** @internal */
export const removeBlank: Command = {
  name: 'remove-blank',
  summary: 'Remove the blank pages',
  help: `Usage: pdfbastion remove-blank <in.pdf> -o <out.pdf>
       pdfbastion remove-blank <in.pdf> --list

Removes the pages where nothing is seen, such as the empty backs of a scan. Dust and the shadow of
the edges of the sheet do not count. A page in doubt is kept.

Options:
      --list              Print the numbers of the blank pages, and write no file
      --pages <pages>     Pages to look at: "1-3, 8", "odd", "even", "last"… (default: all)
  -o, --output <file>     Output file, or - for stdout
      --linearize         Let the first page show before the rest is downloaded
      --password <pw>     Password of the input
      --unlock            Save the result without the encryption of the input
  -f, --force             Replace the output file if it exists
  -q, --quiet             Print nothing on success
  -h, --help              Show this help`,
  async run(args, context) {
    const { values, positionals } = usage(() =>
      parseArgs({
        args: [...args],
        options: {
          ...COMMON_OPTIONS,
          list: { type: 'boolean' },
          pages: { type: 'string' },
          linearize: { type: 'boolean' },
          ...ENCRYPTION_OPTIONS,
        },
        allowPositionals: true,
        strict: true,
      }),
    );
    if (positionals.length !== 1) throw new UsageError('remove-blank takes one input file.');
    const pages = values.pages === undefined ? {} : { pages: values.pages };
    const ctx = context(values.quiet === true);
    if (values.list === true) {
      if (values.output !== undefined) throw new UsageError('--list writes no file: leave out -o.');
      const doc = await openDocument(
        await input(ctx.io, positionals[0] ?? ''),
        values.password === undefined ? {} : { password: values.password },
      );
      try {
        const blank = await doc.blankPages(pages);
        if (blank.length > 0) ctx.io.stdout.write(`${blank.join('\n')}\n`);
      } finally {
        await doc.close();
      }
      return;
    }
    const output = requireOutput(values.output);
    const bytes = await open(await input(ctx.io, positionals[0] ?? ''), values)
      .removeBlankPages(pages)
      .save({ onWarning: ctx.onWarning, linearize: values.linearize === true });
    const written = await writeOutput(ctx.io, output, bytes, values.force === true);
    if (written !== '-') ctx.report(`Wrote ${written}`);
  },
};
