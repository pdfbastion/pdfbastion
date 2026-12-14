import { readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';

import { exportXfdf } from '@pdfbastion/annotate';

import { COMMON_OPTIONS, requireOutput, usage } from '../args.ts';
import type { Command } from '../context.ts';
import { input, UsageError, writeOutput } from '../io.ts';
import { ENCRYPTION_OPTIONS, open } from '../open.ts';

/** @internal */
export const xfdf: Command = {
  name: 'xfdf',
  summary: 'Export annotations to an XFDF file, or import them',
  help: `Usage: pdfbastion xfdf export <in.pdf> [--pages <selection>] [--type <type>]... [-o <out.xfdf>]
       pdfbastion xfdf import <in.pdf> <comments.xfdf> [--keep-both] [--linearize] -o <out.pdf>

XFDF is the XML format PDF applications exchange comments in. An imported annotation replaces the
one of the same name, so a file can be imported again after changes.

Options:
      --pages <pages>   export: pages to read: "1-3, 8", "odd", "last"… (default: all)
      --type <type>     export: only this type, such as highlight or note (repeatable)
      --keep-both       import: keep the annotations that have the same name
      --linearize       import: let the first page show before the rest is downloaded
  -o, --output <file>   Output file, or - for stdout (the default of export)
      --password <pw>   Password of the PDF
      --unlock          import: save the result without the encryption of the PDF
  -f, --force           Replace the output file if it exists
  -q, --quiet           Print nothing on success
  -h, --help            Show this help`,
  async run(args, context) {
    const { values, positionals } = usage(() =>
      parseArgs({
        args: [...args],
        options: {
          ...COMMON_OPTIONS,
          pages: { type: 'string' },
          type: { type: 'string', multiple: true },
          'keep-both': { type: 'boolean' },
          linearize: { type: 'boolean' },
          ...ENCRYPTION_OPTIONS,
        },
        allowPositionals: true,
        strict: true,
      }),
    );
    const [action, file, comments] = positionals;
    const password = values.password === undefined ? {} : { password: values.password };
    const force = values.force === true;

    if (action === 'export') {
      if (file === undefined || positionals.length !== 2) {
        throw new UsageError('xfdf export takes one input file.');
      }
      if (values['keep-both'] || values.linearize || values.unlock) {
        throw new UsageError('--keep-both, --linearize and --unlock are options of xfdf import.');
      }
      const ctx = context(values.quiet === true);
      const xml = await exportXfdf(
        { input: await input(ctx.io, file), ...password },
        {
          onWarning: ctx.onWarning,
          ...(values.pages === undefined ? {} : { pages: values.pages }),
          ...(values.type === undefined ? {} : { types: values.type }),
        },
      );
      const written = await writeOutput(ctx.io, values.output ?? '-', xml, force);
      if (written !== '-') ctx.report(`Wrote ${written}`);
      return;
    }
    if (action === 'import') {
      if (file === undefined || comments === undefined || positionals.length !== 3) {
        throw new UsageError('xfdf import takes a PDF and an XFDF file.');
      }
      if (values.pages !== undefined || values.type !== undefined) {
        throw new UsageError('--pages and --type are options of xfdf export.');
      }
      if (file === '-' && comments === '-') {
        throw new UsageError('Only one of the two files can come from stdin.');
      }
      const output = requireOutput(values.output);
      const ctx = context(values.quiet === true);
      const source = await input(ctx.io, comments);
      const bytes = await open(await input(ctx.io, file), values)
        .importXfdf({
          xfdf:
            typeof source === 'string'
              ? await readFile(source, 'utf8')
              : new TextDecoder().decode(source),
          replace: values['keep-both'] !== true,
        })
        .save({ onWarning: ctx.onWarning, linearize: values.linearize === true });
      const written = await writeOutput(ctx.io, output, bytes, force);
      if (written !== '-') ctx.report(`Wrote ${written}`);
      return;
    }
    throw new UsageError('xfdf needs an action: export or import.');
  },
};
