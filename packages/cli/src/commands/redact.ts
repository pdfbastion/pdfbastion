import { parseArgs } from 'node:util';

import type { Color, PersonalDataType, RedactOptions } from '@pdfbastion/core';

import { area, COMMON_OPTIONS, requireOutput, usage } from '../args.ts';
import type { Command } from '../context.ts';
import { input, UsageError, writeOutput } from '../io.ts';
import { ENCRYPTION_OPTIONS, open } from '../open.ts';

const DETECTORS: readonly PersonalDataType[] = [
  'email',
  'phone',
  'iban',
  'credit-card',
  'fr-nir',
  'fr-siret',
  'fr-siren',
  'es-dni',
  'es-nie',
  'pt-nif',
  'br-cpf',
  'de-steuer-id',
  'gb-nino',
  'us-ssn',
  'date-of-birth',
];

/** `/source/flags`, or a bare source. */
function pattern(value: string): RegExp {
  const literal = /^\/(.+)\/([a-z]*)$/s.exec(value);
  try {
    return literal ? new RegExp(literal[1] ?? '', literal[2]) : new RegExp(value);
  } catch {
    throw new UsageError(`--pattern ${value} is not a valid regular expression.`);
  }
}

/** @internal */
export const redact: Command = {
  name: 'redact',
  summary: 'Remove text, personal data or areas for good',
  help: `Usage: pdfbastion redact <in.pdf> [--detect <list>] [--text <text>…] [--pattern <regex>…] [--area <area>…] -o <out.pdf>

True redaction: what is found is removed from the file and covered with a box. Form fields,
annotations, metadata and bookmarks are cleaned too. Text inside images (scans) is not found:
read it first with "pdfbastion ocr", or redact those areas with --area.

Options:
      --detect <list>     Personal data to find, comma-separated: ${DETECTORS.join(', ')}
      --text <text>       Text to remove, ignoring case (repeatable)
      --pattern <regex>   Regular expression to remove, /source/flags or source (repeatable)
      --area <area>       page:x,y,width,height in points from the top-left (repeatable)
      --fill <color>      Box color, e.g. #000000 (default black)
      --overlay <text>    Text written in each box, e.g. [REDACTED]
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
          detect: { type: 'string', multiple: true },
          text: { type: 'string', multiple: true },
          pattern: { type: 'string', multiple: true },
          area: { type: 'string', multiple: true },
          fill: { type: 'string' },
          overlay: { type: 'string' },
          linearize: { type: 'boolean' },
          ...ENCRYPTION_OPTIONS,
        },
        allowPositionals: true,
        strict: true,
      }),
    );
    const output = requireOutput(values.output);
    if (positionals.length !== 1) throw new UsageError('redact takes one input file.');
    const detect = (values.detect ?? [])
      .flatMap((list) => list.split(','))
      .map((name) => name.trim())
      .filter((name) => name !== '');
    const unknown = detect.find((name) => !DETECTORS.includes(name as PersonalDataType));
    if (unknown !== undefined) {
      throw new UsageError(`Unknown detector ${unknown}: use ${DETECTORS.join(', ')}.`);
    }
    const options: RedactOptions = {
      ...(detect.length > 0 ? { detect: detect as PersonalDataType[] } : {}),
      ...(values.text ? { text: values.text } : {}),
      ...(values.pattern ? { patterns: values.pattern.map(pattern) } : {}),
      ...(values.area ? { areas: values.area.map(area) } : {}),
      ...(values.fill === undefined ? {} : { fill: values.fill as Color }),
      ...(values.overlay === undefined ? {} : { overlayText: values.overlay }),
    };
    if (!options.detect && !options.text && !options.patterns && !options.areas) {
      throw new UsageError('Give --detect, --text, --pattern or --area.');
    }
    const ctx = context(values.quiet === true);
    const bytes = await open(await input(ctx.io, positionals[0] ?? ''), values)
      .redact(options)
      .save({ onWarning: ctx.onWarning, linearize: values.linearize === true });
    const written = await writeOutput(ctx.io, output, bytes, values.force === true);
    if (written !== '-') ctx.report(`Wrote ${written}`);
  },
};
