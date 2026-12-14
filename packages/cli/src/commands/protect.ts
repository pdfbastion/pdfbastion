import { parseArgs } from 'node:util';

import type { Permissions } from '@pdfbastion/core';

import { COMMON_OPTIONS, requireOutput, usage } from '../args.ts';
import type { Command } from '../context.ts';
import { input, UsageError, writeOutput } from '../io.ts';
import { open } from '../open.ts';

/** What `--deny` takes, with the permissions it sets. */
const DENIALS: Readonly<Record<string, Permissions>> = {
  print: { print: false },
  'high-quality-print': { print: 'low-resolution' },
  copy: { copy: false },
  modify: { modify: false },
  annotate: { annotate: false },
  'fill-forms': { fillForms: false },
  assemble: { assemble: false },
  accessibility: { accessibility: false },
};

function permissions(lists: readonly string[]): Permissions {
  const names = lists
    .flatMap((list) => list.split(','))
    .map((name) => name.trim())
    .filter((name) => name !== '');
  let out: Permissions = {};
  for (const name of names) {
    const denial = Object.hasOwn(DENIALS, name) ? DENIALS[name] : undefined;
    if (!denial) {
      throw new UsageError(`Unknown permission ${name}: use ${Object.keys(DENIALS).join(', ')}.`);
    }
    out = { ...out, ...denial };
  }
  // Both given: no printing at all.
  return names.includes('print') ? { ...out, print: false } : out;
}

/** @internal */
export const protect: Command = {
  name: 'protect',
  summary: 'Encrypt a PDF with a password, or limit what readers allow',
  help: `Usage: pdfbastion protect <in.pdf> [--user-password <pw>] [--owner-password <pw>] [--deny <list>] -o <out.pdf>

Encrypts the file with AES-256. Nobody can open it without the user password, and nobody can
recover a lost one. Give --password to change the passwords of a file that is already encrypted.

Options:
      --user-password <pw>   Password to open the file
      --owner-password <pw>  Password to lift the restrictions (default: a random one, which nobody
                             knows)
      --deny <list>          What readers should refuse, comma-separated:
                             ${Object.keys(DENIALS).slice(0, 5).join(', ')},
                             ${Object.keys(DENIALS).slice(5).join(', ')}
  -o, --output <file>        Output file, or - for stdout
      --linearize            Let the first page show before the rest is downloaded
      --password <pw>        Current password of the input
  -f, --force                Replace the output file if it exists
  -q, --quiet                Print nothing on success
  -h, --help                 Show this help

Restrictions are a request: a reader that ignores them can print and copy. Only the user password
keeps the content secret. Passwords given on the command line can be seen by other users of this
machine (process list, shell history).`,
  async run(args, context) {
    const { values, positionals } = usage(() =>
      parseArgs({
        args: [...args],
        options: {
          ...COMMON_OPTIONS,
          'user-password': { type: 'string' },
          'owner-password': { type: 'string' },
          deny: { type: 'string', multiple: true },
          linearize: { type: 'boolean' },
          password: { type: 'string' },
        },
        allowPositionals: true,
        strict: true,
      }),
    );
    const output = requireOutput(values.output);
    if (positionals.length !== 1) throw new UsageError('protect takes one input file.');
    const { 'user-password': userPassword, 'owner-password': ownerPassword } = values;
    // Mostly a shell variable that is not set: the file would open without a password.
    if (userPassword === '') throw new UsageError('--user-password is empty.');
    if (ownerPassword === '') throw new UsageError('--owner-password is empty.');
    const denied = permissions(values.deny ?? []);
    if (
      userPassword === undefined &&
      ownerPassword === undefined &&
      Object.keys(denied).length === 0
    ) {
      throw new UsageError('Give --user-password, --owner-password or --deny.');
    }
    const ctx = context(values.quiet === true);
    const pipeline = open(await input(ctx.io, positionals[0] ?? ''), {
      password: values.password,
    });
    if (userPassword === undefined && values.password !== undefined) {
      const { encryption } = await pipeline.info();
      if (encryption?.hasUserPassword === true) {
        throw new UsageError(
          'The input needs a password to open, and the result would not: add --user-password.',
        );
      }
    }
    const bytes = await pipeline
      .protect({
        ...(userPassword === undefined ? {} : { userPassword }),
        ...(ownerPassword === undefined ? {} : { ownerPassword }),
        permissions: denied,
      })
      .save({ onWarning: ctx.onWarning, linearize: values.linearize === true });
    const written = await writeOutput(ctx.io, output, bytes, values.force === true);
    if (written !== '-') ctx.report(`Wrote ${written}`);
  },
};
