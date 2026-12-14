import { parseArgs } from 'node:util';

import { COMMON_OPTIONS, requireOutput, usage } from '../args.ts';
import type { Command } from '../context.ts';
import { input, UsageError, writeOutput } from '../io.ts';
import { open } from '../open.ts';

/** @internal */
export const unlock: Command = {
  name: 'unlock',
  summary: 'Remove the password and the restrictions of a PDF you can open',
  help: `Usage: pdfbastion unlock <in.pdf> --password <pw> -o <out.pdf>

Saves the PDF without its encryption. It needs the password, or the owner password for a file that
opens without one but restricts changes. Passwords are never guessed.

Options:
      --password <pw>     Password of the input
  -o, --output <file>     Output file, or - for stdout
      --linearize         Let the first page show before the rest is downloaded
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
          password: { type: 'string' },
        },
        allowPositionals: true,
        strict: true,
      }),
    );
    const output = requireOutput(values.output);
    if (positionals.length !== 1) throw new UsageError('unlock takes one input file.');
    const ctx = context(values.quiet === true);
    const bytes = await open(await input(ctx.io, positionals[0] ?? ''), {
      password: values.password,
      unlock: true,
    }).save({ onWarning: ctx.onWarning, linearize: values.linearize === true });
    const written = await writeOutput(ctx.io, output, bytes, values.force === true);
    if (written !== '-') ctx.report(`Wrote ${written}`);
  },
};
