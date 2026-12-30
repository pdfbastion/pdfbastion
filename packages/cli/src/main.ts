/**
 * `pdfbastion <command> …`: dispatch, help, and exit codes (0 success, 1 failure, 2 usage).
 */
import { annotatePlugin } from '@pdfbastion/annotate';
import { isPdfBastionError, use } from '@pdfbastion/core';
import { formsPlugin } from '@pdfbastion/forms';
import { ocrPlugin } from '@pdfbastion/ocr';
import { optimizePlugin } from '@pdfbastion/optimize';
import { securePlugin } from '@pdfbastion/secure';

import packageJson from '../package.json' with { type: 'json' };
import { accessibility } from './commands/accessibility.ts';
import { compare } from './commands/compare.ts';
import { compress } from './commands/compress.ts';
import { create } from './commands/create.ts';
import { grayscale } from './commands/grayscale.ts';
import { images } from './commands/images.ts';
import { info } from './commands/info.ts';
import { merge } from './commands/merge.ts';
import { ocr } from './commands/ocr.ts';
import { protect } from './commands/protect.ts';
import { redact } from './commands/redact.ts';
import { removeBlank } from './commands/remove-blank.ts';
import { repair } from './commands/repair.ts';
import { rotate } from './commands/rotate.ts';
import { run } from './commands/run.ts';
import { sign } from './commands/sign.ts';
import { split } from './commands/split.ts';
import { tables } from './commands/tables.ts';
import { text } from './commands/text.ts';
import { unlock } from './commands/unlock.ts';
import { verify } from './commands/verify.ts';
import { xfdf } from './commands/xfdf.ts';
import type { Command, CommandContext } from './context.ts';
import { CliError, type CliIo, UsageError } from './io.ts';

const COMMANDS: readonly Command[] = [
  merge,
  split,
  rotate,
  removeBlank,
  compress,
  grayscale,
  protect,
  unlock,
  redact,
  repair,
  ocr,
  text,
  tables,
  images,
  create,
  info,
  accessibility,
  sign,
  verify,
  compare,
  xfdf,
  run,
];

function help(): string {
  const width = Math.max(...COMMANDS.map((c) => c.name.length));
  return `PDF Bastion ${packageJson.version}: process PDFs locally. Nothing leaves this machine.

Usage: pdfbastion <command> [options]

Commands:
${COMMANDS.map((c) => `  ${c.name.padEnd(width + 2)}${c.summary}`).join('\n')}

Run "pdfbastion <command> --help" for a command's options.

Examples:
  pdfbastion merge a.pdf b.pdf -o merged.pdf
  pdfbastion split big.pdf --every 10 -o parts/
  pdfbastion rotate scan.pdf --degrees 90 --pages even -o upright.pdf
  pdfbastion compress big.pdf -o small.pdf
  pdfbastion grayscale flyer.pdf -o gray.pdf
  pdfbastion protect payslip.pdf --user-password secret -o locked.pdf
  pdfbastion redact scan.pdf --detect email,iban,phone --overlay '[REDACTED]' -o clean.pdf
  pdfbastion ocr scan.pdf --language fra.traineddata -o searchable.pdf
  pdfbastion text report.pdf --pages 1-3 -o report.txt
  pdfbastion images slides.pdf --format jpeg -o slides/
  pdfbastion create notes.md -o notes.pdf
  pdfbastion info report.pdf --json
  pdfbastion sign contract.pdf --p12 ann.p12 --p12-password-file password.txt -o signed.pdf
  pdfbastion verify contract.pdf --trust company-root.pem
  pdfbastion compare v1.pdf v2.pdf -o differences/
  pdfbastion xfdf export reviewed.pdf -o comments.xfdf
  pdfbastion run recipe.json --input contract=in.pdf -o out.pdf
`;
}

/** Exit codes of `pdfbastion`. @public */
export const EXIT_CODES: { readonly ok: 0; readonly failure: 1; readonly usage: 2 } = {
  ok: 0,
  failure: 1,
  usage: 2,
};

function defaultIo(): CliIo {
  return {
    cwd: process.cwd(),
    stdin: process.stdin,
    stdout: process.stdout,
    stderr: process.stderr,
    env: process.env,
  };
}

/**
 * Run the CLI with these arguments (without `node` and the script) and return the exit code.
 * The `pdfbastion` binary calls it with `process.argv.slice(2)`.
 *
 * @public
 */
export async function main(argv: readonly string[], io: CliIo = defaultIo()): Promise<number> {
  const [name, ...args] = argv;
  if (name === undefined || name === '--help' || name === '-h' || name === 'help') {
    const topic = name === 'help' ? COMMANDS.find((c) => c.name === args[0]) : undefined;
    io.stdout.write(topic ? `${topic.help}\n` : help());
    return name === undefined ? EXIT_CODES.usage : EXIT_CODES.ok;
  }
  if (name === '--version' || name === '-v') {
    io.stdout.write(`${packageJson.version}\n`);
    return EXIT_CODES.ok;
  }
  const command = COMMANDS.find((c) => c.name === name);
  if (!command) {
    io.stderr.write(`pdfbastion: unknown command "${name}". Run "pdfbastion --help".\n`);
    return EXIT_CODES.usage;
  }
  if (args.includes('--help') || args.includes('-h')) {
    io.stdout.write(`${command.help}\n`);
    return EXIT_CODES.ok;
  }
  // Recipes may use any official operation (registering twice is a no-op).
  use(formsPlugin, annotatePlugin, securePlugin, optimizePlugin, ocrPlugin);
  const context = (quiet: boolean): CommandContext => ({
    io,
    report: (line) => {
      if (!quiet) io.stdout.write(`${line}\n`);
    },
    onWarning: (warning) => {
      const page = warning.page === undefined ? '' : ` (page ${warning.page})`;
      io.stderr.write(`pdfbastion: warning [${warning.code}]${page}: ${warning.message}\n`);
    },
  });
  try {
    await command.run(args, context);
    return EXIT_CODES.ok;
  } catch (error) {
    if (error instanceof UsageError) {
      io.stderr.write(
        `pdfbastion ${command.name}: ${error.message}\nRun "pdfbastion ${command.name} --help".\n`,
      );
      return EXIT_CODES.usage;
    }
    if (isPdfBastionError(error) || error instanceof CliError) {
      // The library's message names methods; a recipe has them as steps, other commands an option.
      const message =
        error.code === 'ENCRYPTION_CHOICE_REQUIRED' && command !== run
          ? 'The input is encrypted: add --unlock to save the result without its encryption.'
          : error.message;
      io.stderr.write(`pdfbastion ${command.name}: error [${error.code}]: ${message}\n`);
      return EXIT_CODES.failure;
    }
    const message = error instanceof Error ? error.message : String(error);
    io.stderr.write(`pdfbastion ${command.name}: unexpected error: ${message}\n`);
    return EXIT_CODES.failure;
  }
}
