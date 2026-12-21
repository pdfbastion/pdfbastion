import { readFile, realpath } from 'node:fs/promises';
import { dirname, extname, isAbsolute, relative, resolve } from 'node:path';
import { parseArgs } from 'node:util';

import {
  fromMarkdown,
  type FromMarkdownOptions,
  fromSVG,
  fromText,
  type PageSize,
  type StandardFont,
} from '@pdfbastion/core';
import { markdownImages, svgImages } from '@pdfbastion/core/internal';

import { COMMON_OPTIONS, requireOutput, usage } from '../args.ts';
import type { Command } from '../context.ts';
import { input, UsageError, writeOutput } from '../io.ts';

const PAGE_SIZES = ['A3', 'A4', 'A5', 'Letter', 'Legal', 'Tabloid'] as const;
const FONTS: readonly StandardFont[] = [
  'Helvetica',
  'Helvetica-Bold',
  'Helvetica-Oblique',
  'Helvetica-BoldOblique',
  'Times-Roman',
  'Times-Bold',
  'Times-Italic',
  'Times-BoldItalic',
  'Courier',
  'Courier-Bold',
  'Courier-Oblique',
  'Courier-BoldOblique',
];
const MARKDOWN = new Set(['.md', '.markdown', '.mdown', '.mkd']);

function pageSize(value: string): PageSize {
  const name = PAGE_SIZES.find((size) => size.toLowerCase() === value.toLowerCase());
  if (name) return name;
  const match = /^(\d+(?:\.\d+)?)x(\d+(?:\.\d+)?)$/i.exec(value);
  if (match) return { width: Number(match[1]), height: Number(match[2]) };
  throw new UsageError(
    `--page-size must be ${PAGE_SIZES.join(', ')}, or width x height in points such as 842x595 (got "${value}").`,
  );
}

function points(name: string, value: string): number {
  const number = Number(value);
  if (value.trim() === '' || !Number.isFinite(number) || number < 0) {
    throw new UsageError(`--${name} must be a number of points (got "${value}").`);
  }
  return number;
}

function format(file: string, value: string | undefined): 'markdown' | 'text' | 'svg' {
  if (value === 'markdown' || value === 'text' || value === 'svg') return value;
  if (value !== undefined) throw new UsageError('--format must be markdown, text or svg.');
  const extension = extname(file).toLowerCase();
  if (MARKDOWN.has(extension)) return 'markdown';
  if (extension === '.txt') return 'text';
  if (extension === '.svg') return 'svg';
  throw new UsageError('Give --format markdown, text or svg: the name of the file does not say.');
}

/**
 * The images that the text names, read next to it. A text may come from anyone: it must not reach a
 * file outside its own folder, through `..`, a full path or a link.
 */
async function imagesNextTo(
  file: string,
  addresses: (text: string) => Promise<string[]>,
): Promise<Record<string, string>> {
  const folder = await realpath(dirname(file));
  const images: Record<string, string> = {};
  for (const address of await addresses(new TextDecoder().decode(await readFile(file)))) {
    if (/^[a-z][a-z\d+.-]*:/i.test(address) || isAbsolute(address)) continue;
    let path: string;
    try {
      path = await realpath(resolve(folder, address));
    } catch {
      continue; // no such file: the library writes its text, with a warning
    }
    const inside = relative(folder, path);
    if (inside !== '' && !inside.startsWith('..') && !isAbsolute(inside)) images[address] = path;
  }
  return images;
}

/** @internal */
export const create: Command = {
  name: 'create',
  summary: 'Make a PDF from a Markdown, text or SVG file',
  help: `Usage: pdfbastion create <in.md|in.txt|in.svg> -o <out.pdf>

Headings, lists, tables, code and links of Markdown are laid out, and headings become bookmarks.
Plain text keeps its lines. An SVG drawing gives one page, where it stays a drawing: sharp at any
size, with text that can be selected. Nothing is downloaded: only the images in the folder of the
file are used. HTML is left out.

Options:
      --format <format>     markdown, text or svg (default: from the name of the file)
      --page-size <size>    ${PAGE_SIZES.join(', ')}, or width x height in points
                            such as 842x595 (default A4; for SVG, the size of the drawing)
      --margin <n>          Margins, in points (default 56; for SVG, 0)
      --font-size <n>       Size of the text, in points (default 11). Not for SVG
      --font <font>         A font file (TrueType or OpenType) or, for text, the name of a standard
                            font such as Courier
      --replace-missing     Write ? for the characters that the font lacks, instead of failing
      --no-bookmarks        Do not make bookmarks from the headings
  -o, --output <file>       Output file, or - for stdout
      --linearize           Let the first page show before the rest is downloaded
  -f, --force               Replace the output file if it exists
  -q, --quiet               Print nothing on success
  -h, --help                Show this help`,
  async run(args, context) {
    const { values, positionals } = usage(() =>
      parseArgs({
        args: [...args],
        options: {
          ...COMMON_OPTIONS,
          format: { type: 'string' },
          'page-size': { type: 'string' },
          margin: { type: 'string' },
          'font-size': { type: 'string' },
          font: { type: 'string' },
          'replace-missing': { type: 'boolean' },
          'no-bookmarks': { type: 'boolean' },
          linearize: { type: 'boolean' },
        },
        allowPositionals: true,
        strict: true,
      }),
    );
    const output = requireOutput(values.output);
    const [file] = positionals;
    if (positionals.length !== 1 || file === undefined) {
      throw new UsageError('create takes one input file.');
    }
    const kind = format(file, values.format);
    const { font, margin, 'page-size': size, 'font-size': fontSize } = values;
    const standard = FONTS.find((name) => name.toLowerCase() === font?.toLowerCase());
    if (standard && kind === 'markdown') {
      throw new UsageError('--font must be a font file for Markdown, which needs several styles.');
    }
    if (standard && kind === 'svg') {
      throw new UsageError('--font must be a font file for SVG, which names its own fonts.');
    }
    if (kind === 'svg' && (fontSize !== undefined || values['no-bookmarks'] === true)) {
      throw new UsageError('--font-size and --no-bookmarks are not for SVG.');
    }
    const shared = {
      ...(size === undefined ? {} : { pageSize: pageSize(size) }),
      ...(margin === undefined ? {} : { margin: points('margin', margin) }),
      ...(values['replace-missing'] === true ? { missingCharacters: 'replace' as const } : {}),
    };
    const options = {
      ...shared,
      ...(fontSize === undefined ? {} : { fontSize: points('font-size', fontSize) }),
    };

    const ctx = context(values.quiet === true);
    const source = await input(ctx.io, file);
    const fontFile = font === undefined || standard ? undefined : await input(ctx.io, font);
    let pipeline;
    if (kind === 'text') {
      const own = standard ?? (fontFile === undefined ? undefined : { file: fontFile });
      pipeline = fromText(source, { ...options, ...(own === undefined ? {} : { font: own }) });
    } else if (kind === 'svg') {
      pipeline = fromSVG(source, {
        ...shared,
        ...(typeof source === 'string' ? { images: await imagesNextTo(source, svgImages) } : {}),
        ...(fontFile === undefined ? {} : { fonts: { regular: fontFile } }),
      });
    } else {
      const markdown: FromMarkdownOptions = {
        ...options,
        bookmarks: values['no-bookmarks'] !== true,
        ...(typeof source === 'string'
          ? { images: await imagesNextTo(source, markdownImages) }
          : {}),
        ...(fontFile === undefined ? {} : { fonts: { regular: fontFile } }),
      };
      pipeline = fromMarkdown(source, markdown);
    }
    const bytes = await pipeline.save({
      onWarning: ctx.onWarning,
      linearize: values.linearize === true,
    });
    const written = await writeOutput(ctx.io, output, bytes, values.force === true);
    if (written !== '-') ctx.report(`Wrote ${written}`);
  },
};
