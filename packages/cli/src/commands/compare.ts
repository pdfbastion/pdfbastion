import { parseArgs } from 'node:util';

import {
  compare as comparePdfs,
  type CompareResult,
  type PageComparison,
} from '@pdfbastion/compare';
import type { OutputFile, PdfSource } from '@pdfbastion/core';

import { COMMON_OPTIONS, usage } from '../args.ts';
import type { Command } from '../context.ts';
import { CliError, input, plain, UsageError, writeAll } from '../io.ts';

function numberOption(name: string, value: string): number {
  const number = Number(value);
  if (value.trim() === '' || !Number.isFinite(number)) {
    throw new UsageError(`--${name} must be a number (got "${value}").`);
  }
  return number;
}

function describe(page: PageComparison): string {
  if (page.a === undefined) return `Page ${page.b} added`;
  if (page.b === undefined) return `Page ${page.a} removed`;
  const name = page.a === page.b ? `Page ${page.b}` : `Page ${page.a} → ${page.b}`;
  if (page.status === 'same') return `${name}: same`;
  const lines = [`${name}: changed`];
  if (page.visualDiff !== undefined && page.regions) {
    const share = page.visualDiff * 100;
    const percent = share > 0 && share < 0.01 ? 'under 0.01' : share.toFixed(2);
    lines.push(`  ${percent}% of the page looks different, in ${page.regions.length} area(s)`);
  }
  for (const { type, text } of page.textChanges ?? []) {
    lines.push(`  ${type === 'insert' ? '+' : '-'} ${plain(text)}`);
  }
  return lines.join('\n');
}

/** Human-readable summary: the pages that differ. @internal */
export function formatComparison({ identical, pages }: CompareResult): string {
  if (identical) return `No difference (${pages.length} page(s) compared).\n`;
  return `${pages
    .filter((page) => page.status !== 'same')
    .map(describe)
    .join('\n')}\n`;
}

/** @internal */
export const compare: Command = {
  name: 'compare',
  summary: 'Show the differences between two PDFs',
  help: `Usage: pdfbastion compare <before.pdf> <after.pdf> [-o <dir>] [--json]

Exits with 0 when the pages are the same, 1 when they differ.

Options:
  -o, --output <dir>     Write a PNG of each page that looks different: removed in red, added in blue
      --pages <pages>    Pages to compare in both files: "1-3, 8", odd, last… (default all)
      --mode <mode>      visual or text (default both)
      --dpi <n>          Resolution the pages are drawn at (default 96)
      --threshold <n>    Color difference to ignore, 0 to 1 (default 0.1)
      --json             Print JSON
      --password <pw>    Password of both files
      --password-after <pw>  Password of the second file, when it is another one
  -f, --force            Replace existing files
  -q, --quiet            Print no "Wrote" line
  -h, --help             Show this help`,
  async run(args, context) {
    const { values, positionals } = usage(() =>
      parseArgs({
        args: [...args],
        options: {
          ...COMMON_OPTIONS,
          pages: { type: 'string' },
          mode: { type: 'string' },
          dpi: { type: 'string' },
          threshold: { type: 'string' },
          json: { type: 'boolean' },
          password: { type: 'string' },
          'password-after': { type: 'string' },
        },
        allowPositionals: true,
        strict: true,
      }),
    );
    const [before, after] = positionals;
    if (positionals.length !== 2 || before === undefined || after === undefined) {
      throw new UsageError('compare takes two input files.');
    }
    if (before === '-' && after === '-') {
      throw new UsageError('Only one input can be read from stdin.');
    }
    const { mode, output } = values;
    if (mode !== undefined && mode !== 'visual' && mode !== 'text') {
      throw new UsageError(`--mode must be visual or text (got "${mode}").`);
    }
    if (output !== undefined && mode === 'text') {
      throw new UsageError('--output writes pictures: it needs the visual mode.');
    }
    const dpi = values.dpi === undefined ? {} : { dpi: numberOption('dpi', values.dpi) };
    const threshold =
      values.threshold === undefined
        ? {}
        : { threshold: numberOption('threshold', values.threshold) };
    const ctx = context(values.quiet === true);
    const source = async (path: string, password: string | undefined): Promise<PdfSource> => ({
      input: await input(ctx.io, path),
      ...(password === undefined ? {} : { password }),
    });
    const result = await comparePdfs(
      await source(before, values.password),
      await source(after, values['password-after'] ?? values.password),
      {
        ...dpi,
        ...threshold,
        ...(values.pages === undefined ? {} : { pages: values.pages }),
        ...(mode === undefined ? {} : { modes: [mode] }),
        images: output !== undefined,
      },
    );
    // Pictures go to files, not into the report.
    const images: OutputFile[] = [];
    const pages = result.pages.map(({ image, ...page }) => {
      if (image) images.push(image);
      return page;
    });
    ctx.io.stdout.write(
      values.json === true
        ? `${JSON.stringify({ identical: result.identical, pages }, null, 2)}\n`
        : formatComparison(result),
    );
    if (output !== undefined && images.length > 0) {
      const written = await writeAll(ctx.io, output, images, values.force === true);
      // Not in the JSON: it must stay readable by a program.
      if (values.json !== true) for (const path of written) ctx.report(`Wrote ${path}`);
    }
    if (!result.identical) {
      const changed = pages.filter((page) => page.status !== 'same').length;
      throw new CliError('FILES_DIFFER', `${changed} of ${pages.length} page(s) differ.`);
    }
  },
};
