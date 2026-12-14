import { parseArgs } from 'node:util';

import type { RotationDegrees } from '@pdfbastion/core';

import { COMMON_OPTIONS, negativeValues, requireOutput, usage } from '../args.ts';
import type { Command } from '../context.ts';
import { input, UsageError, writeOutput } from '../io.ts';
import { ENCRYPTION_OPTIONS, open } from '../open.ts';

const DEGREES = new Set([90, 180, 270, -90, -180, -270]);

/** @internal */
export const rotate: Command = {
  name: 'rotate',
  summary: 'Rotate pages',
  help: `Usage: pdfbastion rotate <in.pdf> --degrees <90|180|270|-90…> [--pages <selection>] -o <out.pdf>

Adds a clockwise rotation to the pages (negative: counter-clockwise).

Options:
      --degrees <n>       90, 180, 270, -90, -180 or -270
      --pages <pages>     Pages to rotate: "1-3, 8", "odd", "even", "last"… (default: all)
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
        args: negativeValues(args, ['degrees']),
        options: {
          ...COMMON_OPTIONS,
          degrees: { type: 'string' },
          pages: { type: 'string' },
          linearize: { type: 'boolean' },
          ...ENCRYPTION_OPTIONS,
        },
        allowPositionals: true,
        strict: true,
      }),
    );
    const output = requireOutput(values.output);
    if (positionals.length !== 1) throw new UsageError('rotate takes one input file.');
    const degrees = Number(values.degrees);
    if (values.degrees === undefined || !DEGREES.has(degrees)) {
      throw new UsageError('--degrees must be 90, 180, 270, -90, -180 or -270.');
    }
    const ctx = context(values.quiet === true);
    const bytes = await open(await input(ctx.io, positionals[0] ?? ''), values)
      .rotate({
        degrees: degrees as RotationDegrees,
        ...(values.pages === undefined ? {} : { pages: values.pages }),
      })
      .save({ onWarning: ctx.onWarning, linearize: values.linearize === true });
    const written = await writeOutput(ctx.io, output, bytes, values.force === true);
    if (written !== '-') ctx.report(`Wrote ${written}`);
  },
};
