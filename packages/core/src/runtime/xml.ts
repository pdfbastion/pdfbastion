/**
 * The part of XML that XFDF and SVG need, read without `DOMParser`, which workers and Node do not
 * have. No entity is ever defined, expanded or fetched: document type declarations are refused, or
 * skipped for SVG, where many programs write one.
 */
import { PdfBastionError } from '../errors.ts';

/** @internal */
export interface XmlElement {
  /** Without its namespace prefix, in lower case. */
  readonly name: string;
  /** The namespace prefix, or an empty string. */
  readonly prefix: string;
  readonly attributes: ReadonlyMap<string, string>;
  readonly children: readonly (XmlElement | string)[];
}

const MAX_DEPTH = 100;
/** A document type declaration, with the entities it may define between brackets. */
const DOCTYPE =
  /<!DOCTYPE(?:[^[\]>"']|"[^"]*"|'[^']*')*(?:\[(?:[^\]"']|"[^"]*"|'[^']*')*\]\s*)?>/iy;
const ENTITIES: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
};

export interface XmlOptions {
  /** How errors name the file. Default `'The XFDF'`. */
  readonly label?: string;
  readonly code?: 'INVALID_ARGUMENT' | 'INVALID_INPUT';
  /** Skip a document type declaration. The entities it defines are read as nothing. */
  readonly skipDoctype?: boolean;
  /** Whether to keep an attribute that has a prefix. Default: all. */
  readonly keepAttribute?: (prefix: string, name: string) => boolean;
}

const localName = (name: string): string => name.slice(name.indexOf(':') + 1).toLowerCase();
const prefixOf = (name: string): string =>
  name.includes(':') ? name.slice(0, name.indexOf(':')).toLowerCase() : '';

type Fail = (reason: string, at: number) => PdfBastionError;

function unescapeXml(text: string, at: number, invalid: Fail, lenient: boolean): string {
  if (!text.includes('&')) return text;
  return text.replace(/&([^;&]{0,12}(;?))/g, (_, body: string, end: string) => {
    const entity = end === '' ? undefined : body.slice(0, -1);
    const known = entity === undefined ? undefined : ENTITIES[entity];
    if (known !== undefined) return known;
    const code = /^#(?:x([0-9a-f]+)|([0-9]+))$/i.exec(entity ?? '');
    const value = code ? parseInt(code[1] ?? code[2] ?? '', code[1] === undefined ? 10 : 16) : -1;
    const valid = value > 0 && value <= 0x10ffff && !(value >= 0xd800 && value <= 0xdfff);
    if (!valid && lenient) return '';
    if (!valid) throw invalid(`unknown entity "&${body}"`, at);
    return String.fromCodePoint(value);
  });
}

/** Parses a document and returns its root element. Throws `INVALID_ARGUMENT`, or `options.code`. */
export function parseXml(source: string, options: XmlOptions = {}): XmlElement {
  const invalid: Fail = (reason, position) =>
    new PdfBastionError(
      options.code ?? 'INVALID_ARGUMENT',
      `${options.label ?? 'The XFDF'} is not valid XML: ${reason}.`,
      { details: { position } },
    );
  let lenient = false;
  const xml = source.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  interface Open {
    readonly tag: string;
    readonly attributes: Map<string, string>;
    readonly children: (XmlElement | string)[];
  }
  const stack: Open[] = [];
  let root: XmlElement | undefined;
  let at = 0;

  const skipTo = (end: string, what: string): string => {
    const found = xml.indexOf(end, at);
    if (found < 0) throw invalid(`${what} without an end`, at);
    const content = xml.slice(at, found);
    at = found + end.length;
    return content;
  };
  const match = (pattern: RegExp): RegExpExecArray | null => {
    pattern.lastIndex = at;
    const result = pattern.exec(xml);
    if (result) at = pattern.lastIndex;
    return result;
  };
  const addText = (text: string): void => {
    const parent = stack.at(-1);
    if (parent) parent.children.push(text);
    else if (text.trim() !== '') throw invalid('text outside the root element', at);
  };
  const close = (open: Open): void => {
    const { attributes, children } = open;
    const element = {
      name: localName(open.tag),
      prefix: prefixOf(open.tag),
      attributes,
      children,
    };
    const parent = stack.at(-1);
    if (parent) parent.children.push(element);
    else root = element;
  };

  while (at < xml.length) {
    const start = at;
    if (xml[at] !== '<') {
      const next = xml.indexOf('<', at);
      at = next < 0 ? xml.length : next;
      addText(unescapeXml(xml.slice(start, at), start, invalid, lenient));
    } else if (xml.startsWith('<!--', at)) {
      at += 4;
      skipTo('-->', 'a comment');
    } else if (xml.startsWith('<![CDATA[', at)) {
      at += 9;
      addText(skipTo(']]>', 'a CDATA section'));
    } else if (xml.startsWith('<?', at)) {
      skipTo('?>', 'a processing instruction');
    } else if (xml.startsWith('<!', at)) {
      if (options.skipDoctype !== true || !match(DOCTYPE)) {
        throw invalid('document type declarations are not accepted', at);
      }
      lenient = true;
    } else if (xml.startsWith('</', at)) {
      at += 2;
      const tag = match(/[^\s<>/="']+/y)?.[0];
      const open = stack.pop();
      if (!open || open.tag !== tag || !match(/\s*>/y)) throw invalid('mismatched tags', start);
      close(open);
    } else {
      at += 1;
      const tag = match(/[^\s<>/="']+/y)?.[0];
      if (tag === undefined) throw invalid('"<" without a tag', start);
      if (root) throw invalid('more than one root element', start);
      if (stack.length >= MAX_DEPTH) throw invalid('elements nested too deep', start);
      const attributes = new Map<string, string>();
      for (;;) {
        const attribute = match(/\s+([^\s<>/="']+)\s*=\s*(?:"([^"<]*)"|'([^'<]*)')/y);
        if (!attribute) break;
        const prefix = prefixOf(attribute[1] ?? '');
        // `xmlns:x` names a namespace: it is not the attribute `x`.
        if (prefix === 'xmlns') continue;
        const local = localName(attribute[1] ?? '');
        if (prefix !== '' && options.keepAttribute?.(prefix, local) === false) continue;
        attributes.set(
          local,
          unescapeXml(attribute[2] ?? attribute[3] ?? '', start, invalid, lenient),
        );
      }
      const end = match(/\s*(\/?)>/y);
      if (!end) throw invalid(`the tag "${tag}" is malformed`, start);
      const open: Open = { tag, attributes, children: [] };
      if (end[1] === '/') close(open);
      else stack.push(open);
    }
  }
  if (stack.length > 0 || !root) throw invalid('it ends too early', at);
  return root;
}

/** All the text inside an element. */
export function textContent(element: XmlElement): string {
  return element.children
    .map((child) => (typeof child === 'string' ? child : textContent(child)))
    .join('');
}

export function elements(parent: XmlElement | undefined, name?: string): XmlElement[] {
  return (parent?.children ?? []).filter(
    (child): child is XmlElement =>
      typeof child !== 'string' && (name === undefined || child.name === name),
  );
}

/** Text for an element or an attribute. Characters XML 1.0 cannot hold are dropped. */
export function escapeXml(text: string): string {
  return (
    text
      // eslint-disable-next-line no-control-regex -- not allowed in XML 1.0
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/g, '')
      .replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '�')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
  );
}
