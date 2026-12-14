import { parseArgs } from 'node:util';

import { COMMON_OPTIONS, usage } from '../args.ts';
import type { Command } from '../context.ts';
import { input, UsageError, writeOutput } from '../io.ts';
import { open } from '../open.ts';

/** @internal */
export const text: Command = {
  name: 'text',
  summary: 'Get the text of a PDF',
  help: `Usage: pdfbastion text <in.pdf> [--pages <selection>] [--json] [-o <out.txt>]

Prints the text of the pages, with a form feed between two pages. A scan has none: make it
searchable first with "pdfbastion ocr".

Options:
      --pages <pages>     Pages to read: "1-3, 8", "odd", "last"… (default: all)
      --json              Print JSON: each piece of text with its page, position and font size
  -o, --output <file>     Output file, or - for stdout (the default)
      --password <pw>     Password of the input
  -f, --force             Replace the output file if it exists
  -q, --quiet             Print nothing on success
  -h, --help              Show this help`,
  async run(args, context) {
    const { values, positionals } = usage(() =>
      parseArgs({
        args: [...args],
        options: {
          ...COMMON_OPTIONS,
          pages: { type: 'string' },
          json: { type: 'boolean' },
          password: { type: 'string' },
        },
        allowPositionals: true,
        strict: true,
      }),
    );
    if (positionals.length !== 1) throw new UsageError('text takes one input file.');
    const ctx = context(values.quiet === true);
    const pipeline = open(await input(ctx.io, positionals[0] ?? ''), {
      password: values.password,
    });
    const options = {
      onWarning: ctx.onWarning,
      ...(values.pages === undefined ? {} : { pages: values.pages }),
    };
    const result =
      values.json === true
        ? JSON.stringify(await pipeline.toText({ ...options, withPositions: true }), null, 2)
        : // Control characters in the file could rewrite the terminal.
          (await pipeline.toText(options)).replace(/(?![\n\t\f])\p{Cc}/gu, '');
    const written = await writeOutput(
      ctx.io,
      values.output ?? '-',
      `${result}\n`,
      values.force === true,
    );
    if (written !== '-') ctx.report(`Wrote ${written}`);
  },
};
