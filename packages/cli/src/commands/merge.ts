import { parseArgs } from 'node:util';

import { COMMON_OPTIONS, requireOutput, usage } from '../args.ts';
import type { Command } from '../context.ts';
import { input, UsageError, writeOutput } from '../io.ts';
import { ENCRYPTION_OPTIONS, open } from '../open.ts';

/** @internal */
export const merge: Command = {
  name: 'merge',
  summary: 'Merge PDF files into one, in the order given',
  help: `Usage: pdfbastion merge <a.pdf> <b.pdf> [more.pdf…] -o <out.pdf>

Merges the files in the order given. Form fields and bookmarks are kept.

Options:
  -o, --output <file>   Output file, or - for stdout
      --no-bookmarks    Do not keep the inputs' bookmarks
      --linearize       Let the first page show before the rest is downloaded
      --password <pw>   Password of the first file
      --unlock          Save the result without the encryption of the first file
  -f, --force           Replace the output file if it exists
  -q, --quiet           Print nothing on success
  -h, --help            Show this help`,
  async run(args, context) {
    const { values, positionals } = usage(() =>
      parseArgs({
        args: [...args],
        options: {
          ...COMMON_OPTIONS,
          'no-bookmarks': { type: 'boolean' },
          linearize: { type: 'boolean' },
          ...ENCRYPTION_OPTIONS,
        },
        allowPositionals: true,
        strict: true,
      }),
    );
    const output = requireOutput(values.output);
    if (positionals.length < 2) throw new UsageError('merge needs at least two files.');
    if (positionals.filter((p) => p === '-').length > 1) {
      throw new UsageError('Only one input can be read from stdin (-).');
    }
    const ctx = context(values.quiet === true);
    const [first = '', ...rest] = positionals;
    const others = await Promise.all(rest.map((p) => input(ctx.io, p)));
    const bytes = await open(await input(ctx.io, first), values)
      .merge(others, { bookmarks: values['no-bookmarks'] !== true })
      .save({ onWarning: ctx.onWarning, linearize: values.linearize === true });
    const written = await writeOutput(ctx.io, output, bytes, values.force === true);
    if (written !== '-') ctx.report(`Wrote ${written}`);
  },
};
