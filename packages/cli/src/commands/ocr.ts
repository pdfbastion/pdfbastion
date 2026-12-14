import { parseArgs } from 'node:util';

import { COMMON_OPTIONS, integer, requireOutput, usage } from '../args.ts';
import type { Command } from '../context.ts';
import { input, UsageError, writeOutput } from '../io.ts';
import { ENCRYPTION_OPTIONS, open } from '../open.ts';

/** @internal */
export const ocr: Command = {
  name: 'ocr',
  summary: 'Make scanned pages searchable (OCR)',
  help: `Usage: pdfbastion ocr <in.pdf> --language <file.traineddata> -o <out.pdf>

Reads the words in the picture of each page and adds them as invisible text. What the pages show
does not change. Recognition makes mistakes: check names, numbers and dates.

Needs a Tesseract language file, such as fra.traineddata: get it from
https://github.com/tesseract-ocr/tessdata_fast. Nothing is downloaded for you.

Options:
      --language <file>   Language file to read with
      --pages <pages>     Pages to read: "1-3, 8", odd, last… (default all)
      --pages-with-text   Also read the pages that already have text, and add only missing words
      --dpi <n>           Resolution the pages are read at (default: that of the scan)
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
          language: { type: 'string' },
          pages: { type: 'string' },
          'pages-with-text': { type: 'boolean' },
          dpi: { type: 'string' },
          linearize: { type: 'boolean' },
          ...ENCRYPTION_OPTIONS,
        },
        allowPositionals: true,
        strict: true,
      }),
    );
    const output = requireOutput(values.output);
    const [file] = positionals;
    if (positionals.length !== 1 || file === undefined) {
      throw new UsageError('ocr takes one input file.');
    }
    const { language } = values;
    if (language === undefined || language === '') {
      throw new UsageError('Missing --language: a Tesseract file, such as fra.traineddata.');
    }
    if (file === '-' && language === '-') {
      throw new UsageError('Only one input can be read from stdin.');
    }
    const dpi = values.dpi === undefined ? {} : { dpi: integer('dpi', values.dpi) };
    const ctx = context(values.quiet === true);
    const bytes = await open(await input(ctx.io, file), values)
      .ocr({
        language: await input(ctx.io, language),
        ...dpi,
        ...(values.pages === undefined ? {} : { pages: values.pages }),
        force: values['pages-with-text'] === true,
      })
      .save({ onWarning: ctx.onWarning, linearize: values.linearize === true });
    const written = await writeOutput(ctx.io, output, bytes, values.force === true);
    if (written !== '-') ctx.report(`Wrote ${written}`);
  },
};
