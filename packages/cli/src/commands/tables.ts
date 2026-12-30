import { parseArgs } from 'node:util';

import { type Table, tableToCSV } from '@pdfbastion/core';

import { COMMON_OPTIONS, integer, usage } from '../args.ts';
import type { Command } from '../context.ts';
import { CliError, input, stem, UsageError, writeAll, writeOutput } from '../io.ts';
import { open } from '../open.ts';

const SEPARATORS = { comma: ',', semicolon: ';', tab: '\t' } as const;

/** @internal */
export const tables: Command = {
  name: 'tables',
  summary: 'Get the tables of a PDF, as CSV or JSON',
  help: `Usage: pdfbastion tables <in.pdf> -o <directory>
       pdfbastion tables <in.pdf> --table <number> [-o <out.csv>]
       pdfbastion tables <in.pdf> --json [-o <out.json>]

Writes a CSV file for each table: <name>-table-1.csv, <name>-table-2.csv… Tables come from the tags
of the PDF when it has some, and are worked out from the layout otherwise: check the result. A scan
has none: make it searchable first with "pdfbastion ocr".

A ' is put in front of the cells that a spreadsheet would run as formulas.

Options:
      --table <number>    Only this table, from 1; on stdout by default
      --pages <pages>     Pages to read: "1-3, 8", "odd", "last"… (default: all)
      --separator <name>  comma (default), semicolon or tab. Excel expects semicolon where numbers
                          are written 1,5
      --keep-formulas     Leave formulas as they are: only for files that you trust
      --json              Print JSON: each table with its page and its rows
  -o, --output <path>     Output directory; a file with --table and --json, or - for stdout
      --password <pw>     Password of the input
  -f, --force             Replace the output files if they exist
  -q, --quiet             Print nothing on success
  -h, --help              Show this help`,
  async run(args, context) {
    const { values, positionals } = usage(() =>
      parseArgs({
        args: [...args],
        options: {
          ...COMMON_OPTIONS,
          table: { type: 'string' },
          pages: { type: 'string' },
          separator: { type: 'string' },
          'keep-formulas': { type: 'boolean' },
          json: { type: 'boolean' },
          password: { type: 'string' },
        },
        allowPositionals: true,
        strict: true,
      }),
    );
    if (positionals.length !== 1) throw new UsageError('tables takes one input file.');
    const { json = false, output, force = false } = values;
    if (json && (values.separator !== undefined || values['keep-formulas'] !== undefined)) {
      throw new UsageError('--separator and --keep-formulas do not apply to --json.');
    }
    const name = values.separator ?? 'comma';
    if (!Object.hasOwn(SEPARATORS, name)) {
      throw new UsageError(`--separator must be comma, semicolon or tab (got "${name}").`);
    }
    const separator = SEPARATORS[name as keyof typeof SEPARATORS];
    const wanted = values.table === undefined ? undefined : integer('table', values.table);
    if (!json && wanted === undefined && output === undefined) {
      throw new UsageError('Give an output directory with -o, or --table or --json.');
    }
    const ctx = context(values.quiet === true);
    const source = positionals[0] ?? '';
    const found = await open(await input(ctx.io, source), { password: values.password }).toTables({
      onWarning: ctx.onWarning,
      ...(values.pages === undefined ? {} : { pages: values.pages }),
    });
    const table = wanted === undefined ? undefined : found[wanted - 1];
    if (wanted !== undefined && table === undefined) {
      const count = found.length === 1 ? 'one table was' : `${found.length} tables were`;
      throw new CliError('TABLE_NOT_FOUND', `There is no table ${wanted}: ${count} found.`);
    }
    const csv = (one: Table): string =>
      tableToCSV(one, { separator, keepFormulas: values['keep-formulas'] === true });
    if (json || table) {
      const text = json ? `${JSON.stringify(table ?? found, null, 2)}\n` : csv(table as Table);
      const written = await writeOutput(ctx.io, output ?? '-', text, force);
      if (written !== '-') ctx.report(`Wrote ${written}`);
      return;
    }
    if (found.length === 0) {
      ctx.report('No table in these pages.');
      return;
    }
    const start = source === '-' ? '' : `${stem(source)}-`;
    const files = found.map((one, i) => ({
      name: `${start}table-${i + 1}.csv`,
      bytes: new TextEncoder().encode(csv(one)),
    }));
    for (const path of await writeAll(ctx.io, output ?? '', files, force)) {
      ctx.report(`Wrote ${path}`);
    }
  },
};
