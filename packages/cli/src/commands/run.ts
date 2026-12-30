import { readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';

import { type BinaryInput, type Recipe, runRecipe } from '@pdfbastion/core';

import { COMMON_OPTIONS, pairs, requireOutput, usage } from '../args.ts';
import type { Command } from '../context.ts';
import {
  absolutePath,
  CliError,
  imageExtension,
  input,
  stem,
  UsageError,
  writeAll,
  writeOutput,
} from '../io.ts';

/** @internal */
export const run: Command = {
  name: 'run',
  summary: 'Run a recipe (JSON) on input files',
  help: `Usage: pdfbastion run <recipe.json> --input <id>=<file>… [--secret <name>=<value>…] -o <out>

Runs a recipe saved with toRecipe(). Each recipe input gets its file with --input.
The output follows the recipe:
  pdf      one file (-o <file>, or - for stdout)
  pdfs     several files (-o <dir>)
  images   one image per page (-o <dir>)
  text     text (stdout, or -o <file>)
  info     JSON (stdout, or -o <file>)

Options:
      --input <id>=<file>     File of a recipe input (repeat for each input; - for stdin)
      --secret <name>=<value> Value of a $secret reference, e.g. a password (repeatable)
  -o, --output <path>         Output file or directory
  -f, --force                 Replace existing files
  -q, --quiet                 Print nothing on success
  -h, --help                  Show this help

Secrets given on the command line can be seen by other users of this machine (process list,
shell history): prefer recipes without passwords on shared machines.`,
  async run(args, context) {
    const { values, positionals } = usage(() =>
      parseArgs({
        args: [...args],
        options: {
          ...COMMON_OPTIONS,
          input: { type: 'string', multiple: true },
          secret: { type: 'string', multiple: true },
        },
        allowPositionals: true,
        strict: true,
      }),
    );
    if (positionals.length !== 1) throw new UsageError('run takes one recipe file.');
    const ctx = context(values.quiet === true);
    const recipePath = positionals[0] ?? '';
    const given = pairs('input', values.input);
    const secrets = Object.fromEntries(pairs('secret', values.secret));
    let recipe: Recipe;
    try {
      recipe = JSON.parse(await readFile(absolutePath(ctx.io, recipePath), 'utf8')) as Recipe;
    } catch (cause) {
      throw new CliError(
        'INVALID_RECIPE',
        cause instanceof SyntaxError
          ? `${recipePath} is not valid JSON: ${cause.message}`
          : `Cannot read ${recipePath}.`,
        { cause },
      );
    }

    // The recipe is validated by the library; only its input ids are needed here.
    const list: unknown = (recipe as { inputs?: unknown }).inputs;
    const ids = Array.isArray(list)
      ? list.map((item: unknown) => {
          const id = typeof item === 'object' && item !== null ? (item as { id?: unknown }).id : '';
          return typeof id === 'string' ? id : '';
        })
      : [];
    const missing = ids.filter((id) => !given.has(id));
    if (missing.length > 0) {
      throw new UsageError(
        `Missing --input for ${missing.map((id) => `"${id}"`).join(', ')} (the recipe's inputs: ${ids.join(', ')}).`,
      );
    }
    const unknown = [...given.keys()].filter((id) => !ids.includes(id));
    if (unknown.length > 0) {
      throw new UsageError(`The recipe has no input ${unknown.map((id) => `"${id}"`).join(', ')}.`);
    }
    if ([...given.values()].filter((p) => p === '-').length > 1) {
      throw new UsageError('Only one input can be read from stdin (-).');
    }
    const inputs: Record<string, BinaryInput> = {};
    for (const [id, path] of given) inputs[id] = await input(ctx.io, path);

    const result = await runRecipe(recipe, {
      inputs,
      secrets,
      onWarning: ctx.onWarning,
    });
    const force = values.force === true;
    switch (result.kind) {
      case 'pdf': {
        const written = await writeOutput(
          ctx.io,
          requireOutput(values.output),
          result.bytes,
          force,
        );
        if (written !== '-') ctx.report(`Wrote ${written}`);
        return;
      }
      case 'pdfs':
      case 'imageFiles': {
        const dir = requireOutput(values.output, 'the output directory');
        for (const path of await writeAll(ctx.io, dir, result.files, force)) {
          ctx.report(`Wrote ${path}`);
        }
        return;
      }
      case 'images': {
        const dir = requireOutput(values.output, 'the output directory');
        const name = stem(recipePath);
        const files = result.images.map((image) => ({
          name: `${name}-${image.page}.${imageExtension(image.mimeType)}`,
          bytes: image.bytes,
        }));
        for (const path of await writeAll(ctx.io, dir, files, force)) ctx.report(`Wrote ${path}`);
        return;
      }
      case 'text': {
        const text =
          typeof result.text === 'string'
            ? result.text
            : `${JSON.stringify(result.text, null, 2)}\n`;
        await writeOutput(ctx.io, values.output ?? '-', text, force);
        return;
      }
      case 'tables':
        await writeOutput(
          ctx.io,
          values.output ?? '-',
          `${JSON.stringify(result.tables, null, 2)}\n`,
          force,
        );
        return;
      case 'info':
        await writeOutput(
          ctx.io,
          values.output ?? '-',
          `${JSON.stringify(result.info, null, 2)}\n`,
          force,
        );
        return;
    }
  },
};
