import { readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';

import { addSignature, type SignatureAppearance } from '@pdfbastion/secure';

import { area, COMMON_OPTIONS, requireOutput, usage } from '../args.ts';
import type { Command } from '../context.ts';
import { input, UsageError, writeOutput } from '../io.ts';

/** @internal */
export const sign: Command = {
  name: 'sign',
  summary: 'Sign a PDF with a certificate (.p12 or .pfx file)',
  help: `Usage: pdfbastion sign <in.pdf> --p12 <file> [--p12-password <pw>] -o <out.pdf>

Adds a digital signature (PAdES) after the bytes of the file, so the signatures it already has stay
valid. Sign last: any later change shows as made after signing. Works offline: the date is the one
of this computer.

Options:
      --p12 <file>                 File with your key and your certificate (.p12 or .pfx)
      --p12-password <pw>          Its password
      --p12-password-file <file>   File whose first line is the password
      --reason <text>              Why you sign, such as "I approve this contract"
      --location <text>            Where you are
      --field <name>               Empty signature field to sign, or name of a new one
      --text <text>                Show a name on the page
      --image <file>               Show an image on the page (JPEG, PNG or WebP)
      --area <area>                Where to show it: page:x,y,width,height in points from the
                                   top-left. Not for a field that already has a place
  -o, --output <file>              Output file, or - for stdout
  -f, --force                      Replace the output file if it exists
  -q, --quiet                      Print nothing on success
  -h, --help                       Show this help

An encrypted file cannot be signed: use "pdfbastion unlock" first. A password given on the command
line can be seen by other users of this machine (process list, shell history).`,
  async run(args, context) {
    const { values, positionals } = usage(() =>
      parseArgs({
        args: [...args],
        options: {
          ...COMMON_OPTIONS,
          p12: { type: 'string' },
          'p12-password': { type: 'string' },
          'p12-password-file': { type: 'string' },
          reason: { type: 'string' },
          location: { type: 'string' },
          field: { type: 'string' },
          text: { type: 'string' },
          image: { type: 'string' },
          area: { type: 'string' },
        },
        allowPositionals: true,
        strict: true,
      }),
    );
    const output = requireOutput(values.output);
    const [file] = positionals;
    if (positionals.length !== 1 || file === undefined) {
      throw new UsageError('sign takes one input file.');
    }
    const { p12, text, image, reason, location, field } = values;
    const { 'p12-password': password, 'p12-password-file': passwordFile } = values;
    if (p12 === undefined || p12 === '') {
      throw new UsageError('Missing --p12: the file with your key and your certificate.');
    }
    if (password !== undefined && passwordFile !== undefined) {
      throw new UsageError('Give --p12-password or --p12-password-file, not both.');
    }
    if ([file, p12, passwordFile, image].filter((path) => path === '-').length > 1) {
      throw new UsageError('Only one input can be read from stdin.');
    }
    if (text !== undefined && image !== undefined) {
      throw new UsageError('Give --text or --image, not both.');
    }
    const place = values.area === undefined ? undefined : area(values.area);
    if (place && text === undefined && image === undefined) {
      throw new UsageError('--area needs --text or --image: what to show there.');
    }

    const ctx = context(values.quiet === true);
    let appearance: SignatureAppearance | undefined;
    if (text !== undefined) appearance = { signature: { text }, ...place };
    if (image !== undefined) {
      appearance = { signature: { image: await input(ctx.io, image) }, ...place };
    }
    let secret = password ?? '';
    if (passwordFile !== undefined) {
      const given = await input(ctx.io, passwordFile);
      const bytes = typeof given === 'string' ? await readFile(given) : given;
      secret = new TextDecoder().decode(bytes).split(/\r?\n/, 1)[0] ?? '';
    }
    const bytes = await addSignature(await input(ctx.io, file), {
      signer: { p12: await input(ctx.io, p12), password: secret },
      onWarning: ctx.onWarning,
      ...(appearance === undefined ? {} : { appearance }),
      ...(reason === undefined ? {} : { reason }),
      ...(location === undefined ? {} : { location }),
      ...(field === undefined ? {} : { field }),
    });
    const written = await writeOutput(ctx.io, output, bytes, values.force === true);
    if (written !== '-') ctx.report(`Wrote ${written}`);
  },
};
