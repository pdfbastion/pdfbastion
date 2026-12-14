import { parseArgs } from 'node:util';

import { COMMON_OPTIONS, requireOutput, usage } from '../args.ts';
import type { Command } from '../context.ts';
import { input, UsageError, writeOutput } from '../io.ts';
import { ENCRYPTION_OPTIONS, open } from '../open.ts';

/** @internal */
export const repair: Command = {
  name: 'repair',
  summary: 'Rebuild a damaged or cut PDF',
  help: `Usage: pdfbastion repair <in.pdf> -o <out.pdf>

Rebuilds the structure of a file that does not open well. From a file cut before its end, such as an
interrupted download, the pages that are left are kept, with a warning that says how many.

Options:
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
          linearize: { type: 'boolean' },
          ...ENCRYPTION_OPTIONS,
        },
        allowPositionals: true,
        strict: true,
      }),
    );
    const output = requireOutput(values.output);
    if (positionals.length !== 1) throw new UsageError('repair takes one input file.');
    const ctx = context(values.quiet === true);
    const bytes = await open(await input(ctx.io, positionals[0] ?? ''), values)
      .repair()
      .save({ onWarning: ctx.onWarning, linearize: values.linearize === true });
    const written = await writeOutput(ctx.io, output, bytes, values.force === true);
    if (written !== '-') ctx.report(`Wrote ${written}`);
  },
};
