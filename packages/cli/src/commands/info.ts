import { parseArgs } from 'node:util';

import { type DocumentInfo, type Layer, openDocument } from '@pdfbastion/core';

import { COMMON_OPTIONS, usage } from '../args.ts';
import type { Command } from '../context.ts';
import { input, UsageError, writeOutput } from '../io.ts';

function size(points: number): string {
  return `${Math.round(points * 100) / 100}`;
}

/** Page labels listed in the summary; `--json` has them all. */
const MAX_LABELS = 20;

/** Human-readable summary. @internal */
export function formatInfo(
  info: DocumentInfo,
  layers: readonly Layer[] = [],
  pageLabels: readonly string[] = [],
): string {
  const lines: [string, string][] = [
    ['Pages', String(info.pageCount)],
    ['PDF version', info.pdfVersion],
    ['File size', `${info.byteLength} bytes`],
  ];
  const meta = info.metadata;
  if (meta.title !== undefined) lines.push(['Title', meta.title]);
  if (meta.language !== undefined) lines.push(['Language', meta.language]);
  if (meta.author !== undefined) lines.push(['Author', meta.author]);
  if (meta.subject !== undefined) lines.push(['Subject', meta.subject]);
  if (meta.keywords !== undefined) lines.push(['Keywords', meta.keywords.join(', ')]);
  if (meta.creator !== undefined) lines.push(['Creator', meta.creator]);
  if (meta.producer !== undefined) lines.push(['Producer', meta.producer]);
  if (meta.creationDate !== undefined) lines.push(['Created', meta.creationDate.toISOString()]);
  if (meta.modificationDate !== undefined) {
    lines.push(['Modified', meta.modificationDate.toISOString()]);
  }
  lines.push([
    'Encryption',
    info.encryption === null
      ? 'none'
      : `${info.encryption.algorithm}${info.encryption.hasUserPassword ? ', password to open' : ''}`,
  ]);
  lines.push([
    'Form',
    info.form === null ? 'none' : `${info.form.type}, ${info.form.fieldCount} field(s)`,
  ]);
  lines.push(['Signatures', String(info.signatureCount)]);
  lines.push(['Attachments', String(info.attachmentCount)]);
  lines.push(['JavaScript', info.hasJavaScript ? 'yes' : 'no']);

  // Only when they say more than the page numbers.
  if (pageLabels.some((label, index) => label !== String(index + 1))) {
    const more = pageLabels.length > MAX_LABELS ? ', …' : '';
    lines.push([
      'Page labels',
      `${pageLabels
        .slice(0, MAX_LABELS)
        .map((label) => (label === '' ? '(empty)' : label))
        .join(', ')}${more}`,
    ]);
  }
  for (const layer of layers) {
    const title = [...layer.path, layer.name].join(' / ');
    lines.push(['Layer', `${title}${layer.visible ? '' : ' (hidden)'}`]);
  }

  // Page sizes, grouped: "1-3: 595.28 × 841.89 pt", rotation noted.
  const groups: { from: number; to: number; label: string }[] = [];
  for (const page of info.pages) {
    const label = `${size(page.width)} × ${size(page.height)} pt${page.rotation === 0 ? '' : `, rotated ${page.rotation}°`}`;
    const last = groups.at(-1);
    if (last && last.label === label && last.to === page.number - 1) last.to = page.number;
    else groups.push({ from: page.number, to: page.number, label });
  }
  for (const group of groups) {
    const pages = group.from === group.to ? `${group.from}` : `${group.from}-${group.to}`;
    lines.push([`Page ${pages}`, group.label]);
  }
  const width = Math.max(...lines.map(([key]) => key.length));
  return `${lines.map(([key, value]) => `${`${key}:`.padEnd(width + 2)}${value}`).join('\n')}\n`;
}

/** @internal */
export const info: Command = {
  name: 'info',
  summary: 'Show pages, metadata, encryption, forms and layers of a PDF',
  help: `Usage: pdfbastion info <in.pdf> [--json]

Options:
      --json            Print JSON (dates as ISO 8601 strings)
      --password <pw>   Password of the input
  -o, --output <file>   Write to a file instead of stdout
  -f, --force           Replace the output file if it exists
  -h, --help            Show this help`,
  async run(args, context) {
    const { values, positionals } = usage(() =>
      parseArgs({
        args: [...args],
        options: { ...COMMON_OPTIONS, json: { type: 'boolean' }, password: { type: 'string' } },
        allowPositionals: true,
        strict: true,
      }),
    );
    if (positionals.length !== 1) throw new UsageError('info takes one input file.');
    const ctx = context(values.quiet === true);
    await using doc = await openDocument(
      await input(ctx.io, positionals[0] ?? ''),
      values.password === undefined ? {} : { password: values.password },
    );
    const result = await doc.info();
    const layers = await doc.layers();
    const pageLabels = await doc.pageLabels();
    const text =
      values.json === true
        ? `${JSON.stringify({ ...result, layers, pageLabels }, null, 2)}\n`
        : formatInfo(result, layers, pageLabels);
    await writeOutput(ctx.io, values.output ?? '-', text, values.force === true);
  },
};
