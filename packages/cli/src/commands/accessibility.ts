import { parseArgs } from 'node:util';

import {
  type AccessibilityReport,
  type AccessibilityRule,
  checkAccessibility,
} from '@pdfbastion/core';

import { COMMON_OPTIONS, usage } from '../args.ts';
import type { Command } from '../context.ts';
import { CliError, input, plain, UsageError, writeOutput } from '../io.ts';

const RULES: Readonly<Record<AccessibilityRule, string>> = {
  title: 'title of the document',
  language: 'language',
  tags: 'tags',
  'image-alt': 'texts of pictures',
  'heading-order': 'order of titles',
  'table-headers': 'headers of tables',
  'field-name': 'descriptions of fields',
  'page-text': 'text of scanned pages',
};

const NOTE =
  'This is not a certificate: only a person can tell whether a document is easy to read.';

/** Human-readable report. @internal */
export function formatAccessibility({ issues, checked }: AccessibilityReport): string {
  const known = Object.keys(RULES) as AccessibilityRule[];
  const skipped = known.filter((rule) => !checked.includes(rule)).map((rule) => RULES[rule]);
  const places = issues.map(({ page }) => (page === undefined ? 'Document' : `Page ${page}`));
  const width = Math.max(0, ...places.map((place) => place.length));
  return [
    ...issues.map(
      ({ rule, message }, i) => `${(places[i] ?? '').padEnd(width)}  ${plain(message)} [${rule}]`,
    ),
    issues.length === 0 ? 'No issue found.' : `\n${issues.length} issue(s) found.`,
    ...(skipped.length === 0 ? [] : [`Not checked, for lack of tags: ${skipped.join(', ')}.`]),
    NOTE,
    '',
  ].join('\n');
}

/** @internal */
export const accessibility: Command = {
  name: 'accessibility',
  summary: 'Find what makes a PDF hard to read with a screen reader',
  help: `Usage: pdfbastion accessibility <in.pdf> [--json]

Checks what a program can tell: the title and the language of the document, its tags, the texts of
its pictures, the order of its titles, the headers of its tables, the descriptions of its form
fields, and its scanned pages. ${NOTE}

Exits with 0 when no issue is found, 1 otherwise.

Options:
      --json            Print JSON
      --password <pw>   Password of the input
  -o, --output <file>   Write to a file instead of stdout
  -f, --force           Replace the output file if it exists
  -q, --quiet           Print nothing on success
  -h, --help            Show this help`,
  async run(args, context) {
    const { values, positionals } = usage(() =>
      parseArgs({
        args: [...args],
        options: {
          ...COMMON_OPTIONS,
          json: { type: 'boolean' },
          password: { type: 'string' },
        },
        allowPositionals: true,
        strict: true,
      }),
    );
    if (positionals.length !== 1) throw new UsageError('accessibility takes one input file.');
    const ctx = context(values.quiet === true);
    const report = await checkAccessibility({
      input: await input(ctx.io, positionals[0] ?? ''),
      ...(values.password === undefined ? {} : { password: values.password }),
    });
    const { length } = report.issues;
    if (length > 0 || values.quiet !== true || values.output !== undefined) {
      const text =
        values.json === true ? `${JSON.stringify(report, null, 2)}\n` : formatAccessibility(report);
      await writeOutput(ctx.io, values.output ?? '-', text, values.force === true);
    }
    if (length > 0) throw new CliError('ACCESSIBILITY_ISSUES', `${length} issue(s) found.`);
  },
};
