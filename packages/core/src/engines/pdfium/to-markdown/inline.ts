/** Lines of text to Markdown: styles, links, words cut at the end of a line, special characters. */
import { type Line, lineText } from './blocks.ts';
import type { Style } from './page.ts';

type Shift = 'sup' | 'sub' | undefined;
interface Part extends Style {
  text: string;
  readonly shift: Shift;
}

export interface InlineOptions {
  /** Leave out bold, for titles and the first row of tables. */
  readonly plain?: boolean;
  /** Lines (by index) that start after a line break. */
  readonly breaks?: ReadonlySet<number>;
  /** In a cell: no line breaks, and `|` is written so that it does not end the cell. */
  readonly cell?: boolean;
}

/** Chinese, Japanese and Thai are written without spaces: neither between two lines. */
const NO_SPACES = /[\u0e00-\u0e7f\u3000-\u30ff\u3400-\u9fff\uff00-\uffef]/;

const SOFT_HYPHEN = '\u00ad';

/** Characters that Markdown would take for its own. */
function escape(text: string, cell: boolean): string {
  let out = text
    .replaceAll(SOFT_HYPHEN, '-')
    .replace(/[\\`*]/g, '\\$&')
    // Inside a word, `_` is only itself.
    .replace(/(?<![\p{L}\p{N}])_|_(?![\p{L}\p{N}])/gu, '\\_')
    .replace(/~(?=~)/g, '\\~')
    .replace(/\](?=[([:])/g, '\\]')
    .replace(/<(?=[a-z/!?])/gi, '\\<')
    .replace(/&(?=#?\w+;)/g, '\\&');
  if (cell) out = out.replaceAll('|', '\\|');
  return out;
}

/** Characters that mean something at the start of a line only. @internal */
export function escapeStart(text: string): string {
  return text
    .replace(/^(?:#{1,6}(?=\s|$)|>|[-+](?=\s|$)|(?:=+|-{2,}|_{3,})\s*$|~{3})/, '\\$&')
    .replace(/^(\d{1,9})([.)])(?=\s|$)/, '$1\\$2');
}

const same = (a: Part, b: Part): boolean =>
  a.bold === b.bold &&
  a.italic === b.italic &&
  a.mono === b.mono &&
  a.link === b.link &&
  a.shift === b.shift;

/** The lines as one text, in parts of one style. `\n` for a line break. */
function join(lines: readonly Line[], { plain, breaks, cell }: InlineOptions): Part[] {
  const parts: Part[] = [];
  const add = (text: string, style: Style & { readonly shift: Shift }): void => {
    const { italic, link, shift } = style;
    const part: Part = {
      text,
      bold: style.bold && plain !== true,
      italic,
      mono: style.mono && plain !== true,
      link,
      shift,
    };
    const last = parts.at(-1);
    if (last && same(last, part)) last.text += text;
    else parts.push(part);
  };
  lines.forEach((line, n) => {
    line.forEach((piece, i) => {
      const last = parts.at(-1);
      let glue = '';
      if (last && i === 0) {
        const cut = last.text.endsWith(SOFT_HYPHEN) || /\p{L}[-\u2010]$/u.test(last.text);
        if (breaks?.has(n) && cell !== true) glue = '\n';
        else if (cut && /^\p{Ll}/u.test(piece.text)) last.text = last.text.slice(0, -1);
        else if (/[-\u2010/]$/.test(last.text) && !/\s[-\u2010/]$/.test(last.text)) glue = '';
        else if (!NO_SPACES.test(last.text.slice(-1)) || !NO_SPACES.test(piece.text)) glue = ' ';
      } else if (last && piece.space) glue = ' ';
      if (last && glue !== '') last.text += glue;
      add(piece.text, piece);
    });
  });
  // A whole text in a typewriter font is a text; words of it in another text are code.
  return parts.every(({ mono }) => mono) ? parts.map((part) => ({ ...part, mono: false })) : parts;
}

/** The text of the lines, without styles. @internal */
export function plainText(lines: readonly Line[]): string {
  return join(lines, { cell: true, plain: true })
    .map(({ text }) => text)
    .join('')
    .replaceAll(SOFT_HYPHEN, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

function wrap(text: string, mark: string): string {
  const [, before = '', inner = '', after = ''] = /^(\s*)([\s\S]*?)(\s*)$/.exec(text) ?? [];
  return inner === '' ? text : `${before}${mark}${inner}${mark}${after}`;
}

function code(text: string): string {
  const [, before = '', inner = '', after = ''] = /^(\s*)([\s\S]*?)(\s*)$/.exec(text) ?? [];
  if (inner === '') return text;
  const fence = '`'.repeat(
    Math.max(0, ...[...inner.matchAll(/`+/g)].map(([run]) => run.length)) + 1,
  );
  const pad = inner.startsWith('`') || inner.endsWith('`') ? ' ' : '';
  return `${before}${fence}${pad}${inner}${pad}${fence}${after}`;
}

/** Parts of one link or none, as Markdown. */
function styled(parts: readonly Part[], cell: boolean): string {
  let out = '';
  for (let i = 0; i < parts.length;) {
    const part = parts[i];
    if (!part) break;
    // One pair of `**` around bold text that is partly italic.
    let end = i + 1;
    if (part.bold) while (parts[end]?.bold) end += 1;
    const inner = parts
      .slice(i, end)
      .map(({ text, italic, mono, shift }) => {
        let written = mono && !text.includes('\n') ? code(text) : escape(text, cell);
        if (cell && mono) written = written.replaceAll('|', '\\|');
        if (shift !== undefined)
          written = `<${shift}>${written.trim()}</${shift}>${/\s$/.test(text) ? ' ' : ''}`;
        return italic && /[\p{L}\p{N}]/u.test(text) ? wrap(written, '*') : written;
      })
      .join('');
    // Bold around a lone sign, such as a dash, says nothing.
    out += part.bold && /[\p{L}\p{N}]/u.test(inner) ? wrap(inner, '**') : inner;
    i = end;
  }
  return out;
}

/** @internal */
export function inline(lines: readonly Line[], options: InlineOptions = {}): string {
  const parts = join(lines, options);
  const cell = options.cell === true;
  let out = '';
  for (let i = 0; i < parts.length;) {
    const link = parts[i]?.link;
    let end = i + 1;
    while (end < parts.length && parts[end]?.link === link) end += 1;
    const run = parts.slice(i, end);
    const text = run.map((part) => part.text).join('');
    const written = styled(run, cell);
    if (link === undefined || text.trim() === '') out += written;
    else if (text.trim() === link || `mailto:${text.trim()}` === link) {
      out += text.replace(text.trim(), () => `<${text.trim()}>`);
    } else {
      const url = /[\s()<>|]/.test(link)
        ? `<${encodeURI(decode(link)).replaceAll('|', '%7C')}>`
        : link;
      const [, before = '', inner = '', after = ''] = /^(\s*)([\s\S]*?)(\s*)$/.exec(written) ?? [];
      out += `${before}[${inner}](${url})${after}`;
    }
    i = end;
  }
  return out
    .replace(/\s*(?:\.\s?){4,}\s*(?=[\divxlc]+\s*(?:\n|$))/gi, ' … ')
    .replace(/[ \t]+/g, ' ')
    .replace(/ ?\n ?/g, '\\\n')
    .trim();
}

function decode(url: string): string {
  try {
    return decodeURI(url);
  } catch {
    return url;
  }
}

/** A line of leading dots, in a table of contents: `Title ....... 5`. @internal */
export const LEADERS: RegExp = /(?:\.\s?){4,}\s*[\divxlc]+\s*$/i;

/** @internal */
export const hasLeaders = (line: Line): boolean => LEADERS.test(lineText(line));
