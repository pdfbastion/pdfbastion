import { parseArgs } from 'node:util';

import type { Color, ImageFormat } from '@pdfbastion/core';

import { COMMON_OPTIONS, integer, percent, requireOutput, usage } from '../args.ts';
import type { Command } from '../context.ts';
import { imageExtension, input, stem, UsageError, writeAll } from '../io.ts';
import { open } from '../open.ts';

const FORMATS: Readonly<Record<string, ImageFormat>> = {
  png: 'png',
  jpeg: 'jpeg',
  jpg: 'jpeg',
  webp: 'webp',
};

/** @internal */
export const images: Command = {
  name: 'images',
  summary: 'Turn pages into images, or take out the images of a PDF',
  help: `Usage: pdfbastion images <in.pdf> [--pages <selection>] [--format <png|jpeg|webp>] [--dpi <n>] -o <dir>
       pdfbastion images <in.pdf> --extract [--pages <selection>] -o <dir>

Draws each page as an image. With --extract, writes the images placed in the
pages instead: JPEG unchanged where possible, PNG for the others.

Options:
      --pages <pages>     Pages to read: "1-3, 8", "odd", "last"… (default: all)
      --format <format>   png, jpeg or webp (default png)
      --dpi <n>           Resolution (default 144)
      --quality <n>       JPEG and WebP quality, 1 to 100 (default 85)
      --background <c>    Color behind the page, e.g. #ffffff (the default), or transparent
      --extract           Write the images inside the PDF, not the pages
  -o, --output <dir>      Output directory (created when missing)
      --password <pw>     Password of the input
  -f, --force             Replace existing files
  -q, --quiet             Print nothing on success
  -h, --help              Show this help`,
  async run(args, context) {
    const { values, positionals } = usage(() =>
      parseArgs({
        args: [...args],
        options: {
          ...COMMON_OPTIONS,
          pages: { type: 'string' },
          format: { type: 'string' },
          dpi: { type: 'string' },
          quality: { type: 'string' },
          background: { type: 'string' },
          extract: { type: 'boolean' },
          password: { type: 'string' },
        },
        allowPositionals: true,
        strict: true,
      }),
    );
    const output = requireOutput(values.output, 'the output directory');
    if (positionals.length !== 1) throw new UsageError('images takes one input file.');
    const { background } = values;
    const drawing = [values.format, values.dpi, values.quality, background];
    if (values.extract === true && drawing.some((value) => value !== undefined)) {
      throw new UsageError(
        '--format, --dpi, --quality and --background do not apply to --extract.',
      );
    }
    const format = FORMATS[values.format ?? 'png'];
    if (format === undefined) {
      throw new UsageError(`--format must be png, jpeg or webp (got "${values.format ?? ''}").`);
    }
    const dpi = values.dpi === undefined ? {} : { dpi: integer('dpi', values.dpi) };
    const quality =
      values.quality === undefined ? {} : { quality: percent('quality', values.quality) };
    const ctx = context(values.quiet === true);
    const source = positionals[0] ?? '';
    const pipeline = open(await input(ctx.io, source), { password: values.password });
    const common = {
      onWarning: ctx.onWarning,
      ...(values.pages === undefined ? {} : { pages: values.pages }),
    };
    let files;
    if (values.extract === true) {
      files = await pipeline.extractImages(common);
    } else {
      const pages = await pipeline.toImages({
        ...common,
        ...dpi,
        ...quality,
        format,
        ...(background === undefined ? {} : { background: background as Color | 'transparent' }),
      });
      const name = source === '-' ? 'page' : stem(source);
      files = pages.map((page) => ({
        name: `${name}-${page.page}.${imageExtension(page.mimeType)}`,
        bytes: page.bytes,
      }));
    }
    if (files.length === 0) {
      ctx.report('No image in these pages.');
      return;
    }
    const written = await writeAll(ctx.io, output, files, values.force === true);
    for (const path of written) ctx.report(`Wrote ${path}`);
  },
};
