import { stat } from 'node:fs/promises';
import { parseArgs } from 'node:util';

import type { CompressOptions } from '@pdfbastion/core';

import { COMMON_OPTIONS, integer, percent, requireOutput, usage } from '../args.ts';
import type { Command } from '../context.ts';
import { input, UsageError, writeOutput } from '../io.ts';
import { ENCRYPTION_OPTIONS, open } from '../open.ts';

const LEVELS: readonly NonNullable<CompressOptions['level']>[] = ['light', 'balanced', 'strong'];

function size(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kilobytes = bytes / 1024;
  return kilobytes < 1024 ? `${Math.round(kilobytes)} KB` : `${(kilobytes / 1024).toFixed(1)} MB`;
}

/** @internal */
export const compress: Command = {
  name: 'compress',
  summary: 'Make a PDF smaller',
  help: `Usage: pdfbastion compress <in.pdf> [--level <light|balanced|strong>] -o <out.pdf>

Draws the images again at a lower resolution and quality, and removes what nothing uses. Text stays
text. A file without large images gets little smaller.

Options:
      --level <level>     light, balanced or strong (default balanced)
      --dpi <n>           Highest resolution of the images (default: that of the level)
      --quality <n>       JPEG quality, 1 to 100 (default: that of the level)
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
          level: { type: 'string' },
          dpi: { type: 'string' },
          quality: { type: 'string' },
          linearize: { type: 'boolean' },
          ...ENCRYPTION_OPTIONS,
        },
        allowPositionals: true,
        strict: true,
      }),
    );
    const output = requireOutput(values.output);
    if (positionals.length !== 1) throw new UsageError('compress takes one input file.');
    const level = LEVELS.find((name) => name === values.level);
    if (values.level !== undefined && level === undefined) {
      throw new UsageError(`--level must be ${LEVELS.join(', ')} (got "${values.level}").`);
    }
    const options: CompressOptions = {
      ...(level === undefined ? {} : { level }),
      ...(values.dpi === undefined ? {} : { imageDpi: integer('dpi', values.dpi) }),
      ...(values.quality === undefined ? {} : { imageQuality: percent('quality', values.quality) }),
    };
    const ctx = context(values.quiet === true);
    const source = await input(ctx.io, positionals[0] ?? '');
    const before = typeof source === 'string' ? (await stat(source)).size : source.length;
    const bytes = await open(source, values)
      .compress(options)
      .save({ onWarning: ctx.onWarning, linearize: values.linearize === true });
    const written = await writeOutput(ctx.io, output, bytes, values.force === true);
    if (written !== '-') {
      ctx.report(`Wrote ${written} (${size(bytes.length)}, was ${size(before)})`);
    }
  },
};
