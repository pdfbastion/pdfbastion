/**
 * What a program can tell of how a document is read by assistive software, for
 * `checkAccessibility()`: its title, its language, and its tags. The pages themselves are looked at
 * with PDFium (`engines/pdfium/scanned.ts`).
 */
import {
  decodePDFRawStream,
  type PDFDict,
  type PDFDocument,
  PDFNumber,
  type PDFObject,
  PDFRawStream,
} from '@cantoo/pdf-lib';

import type { AccessibilityIssue, AccessibilityRule } from '../../api/accessibility.ts';
import { arrayOf, dictOf, name, nameOf, numberOf, pageFinder, resolve, textOf } from './objects.ts';

/** `fr`, `en-GB`, `zh-Hant-TW` (BCP 47). @internal */
export const LANGUAGE: RegExp = /^[a-z]{2,3}(?:-[a-z0-9]{1,8})*$/i;

/** Tags nest; stop at this depth. */
const MAX_DEPTH = 200;
const TITLE = /^H([1-6])$/;
/** Standard types that a file may not give another meaning to. */
const KNOWN = /^(?:H[1-6]|Figure|Table|T[HRD]|Artifact)$/;
/** Annotation flags: hidden, not shown on screen. */
const NOT_SEEN = 0b100010;

const filled = (text: string | undefined): boolean => text !== undefined && text.trim() !== '';

/** The title that the XMP metadata gives. */
function hasXmpTitle(pdf: PDFDocument): boolean {
  const stream = resolve(pdf.context, pdf.catalog.get(name('Metadata')));
  if (!(stream instanceof PDFRawStream)) return false;
  try {
    const xmp = new TextDecoder().decode(decodePDFRawStream(stream).decode());
    const title = /<dc:title\b[^>]*>([\s\S]*?)<\/dc:title>/.exec(xmp)?.[1] ?? '';
    return title.replace(/<[^>]*>/g, '').trim() !== '';
  } catch {
    return false;
  }
}

function hasTitle(pdf: PDFDocument): boolean {
  const info = dictOf(pdf.context, pdf.context.trailerInfo.Info);
  return filled(textOf(pdf.context, info?.get(name('Title')))) || hasXmpTitle(pdf);
}

/** What the tags of a document say, in reading order. */
class Tags {
  readonly issues: AccessibilityIssue[] = [];
  /** Pages (from 1) with a picture that has a text. */
  readonly described = new Set<number>();
  readonly #pdf: PDFDocument;
  readonly #roles: PDFDict | undefined;
  readonly #pages: ReadonlyMap<PDFObject, number>;
  readonly #seen = new Set<PDFDict>();
  /** Level of the last title. */
  #level = 0;

  constructor(pdf: PDFDocument, root: PDFDict) {
    this.#pdf = pdf;
    this.#roles = dictOf(pdf.context, root.get(name('RoleMap')));
    this.#pages = new Map(pdf.getPages().map((page, i) => [page.ref, i + 1]));
    this.#visit(root.get(name('K')), undefined, 0);
  }

  /** The standard type of a tag: a file may name its own, and say what each one stands for. */
  #type(tag: PDFDict): string {
    let type = nameOf(this.#pdf.context, tag.get(name('S'))) ?? '';
    for (let i = 0; i < 16 && !KNOWN.test(type); i += 1) {
      const next = nameOf(this.#pdf.context, this.#roles?.get(name(type)));
      if (next === undefined) break;
      type = next;
    }
    return type;
  }

  #pageOf(dict: PDFDict): number | undefined {
    const page = dict.get(name('Pg'));
    return page === undefined ? undefined : this.#pages.get(page);
  }

  /** What is under an entry of the tree: whether it holds something, its page, and rows and headers. */
  #visit(entry: PDFObject | undefined, page: number | undefined, depth: number): Found {
    const { context } = this.#pdf;
    const value = resolve(context, entry);
    // The number of a marked content: on the page of its tag.
    if (value instanceof PDFNumber) return { ...NOTHING, content: true, page };
    const list = arrayOf(context, value);
    if (list) {
      return list
        .asArray()
        .map((child) => this.#visit(child, page, depth + 1))
        .reduce(both, NOTHING);
    }
    const tag = dictOf(context, value);
    if (!tag || this.#seen.has(tag) || depth > MAX_DEPTH) return NOTHING;
    this.#seen.add(tag);
    const own = this.#pageOf(tag) ?? page;
    // A marked content or an annotation, with its page.
    if (!tag.has(name('S'))) return { ...NOTHING, content: true, page: own };
    const type = this.#type(tag);
    if (type === 'Artifact') return NOTHING;
    const level = Number(TITLE.exec(type)?.[1] ?? 0);
    // Before what is under it, to keep the order of the text.
    const place = level > 0 || type === 'Table' ? this.issues.length : -1;
    const before = this.#level;
    if (level > 0) this.#level = level;
    const found = this.#visit(tag.get(name('K')), own, depth + 1);
    const at = this.#pageOf(tag) ?? found.page ?? page;
    const add = (issue: Pick<AccessibilityIssue, 'rule' | 'message'>, index: number): void => {
      this.issues.splice(index, 0, { ...issue, ...(at === undefined ? {} : { page: at }) });
    };
    if (level > before + 1) {
      const message =
        before === 0
          ? `The first title is of level ${level}, not 1.`
          : `A title of level ${level} comes after one of level ${before}.`;
      add({ rule: 'heading-order', message }, place);
    }
    if (type === 'Figure' && found.content) {
      const text = ['Alt', 'ActualText'].some((key) => filled(textOf(context, tag.get(name(key)))));
      if (!text) add({ rule: 'image-alt', message: 'A picture has no text.' }, this.issues.length);
      else if (at !== undefined) this.described.add(at);
    }
    if (type === 'Table') {
      if (found.rows && !found.headers) {
        add(
          { rule: 'table-headers', message: 'A table does not say which cells are headers.' },
          place,
        );
      }
      // Those of a table inside a cell are not those of the table around it.
      return { ...NOTHING, content: found.content, page: at };
    }
    return {
      content: found.content,
      page: at,
      rows: found.rows || type === 'TR',
      headers: found.headers || type === 'TH',
    };
  }
}

interface Found {
  readonly content: boolean;
  /** Of the first content. */
  readonly page: number | undefined;
  readonly rows: boolean;
  readonly headers: boolean;
}

const NOTHING: Found = { content: false, page: undefined, rows: false, headers: false };

const both = (a: Found, b: Found): Found => ({
  content: a.content || b.content,
  page: a.page ?? b.page,
  rows: a.rows || b.rows,
  headers: a.headers || b.headers,
});

/** The fields that are seen and have no name for people. */
function fieldIssues(pdf: PDFDocument): AccessibilityIssue[] {
  if (!pdf.catalog.has(name('AcroForm'))) return [];
  const { context } = pdf;
  const pageOf = pageFinder(pdf);
  const out: AccessibilityIssue[] = [];
  for (const field of pdf.getForm().getFields()) {
    const { dict } = field.acroField;
    const widgets = field.acroField.getWidgets().map((widget) => widget.dict);
    const seen = widgets.find((widget) => {
      const flags = numberOf(context, widget.get(name('F'))) ?? 0;
      const [x1 = 0, y1 = 0, x2 = 0, y2 = 0] = (
        arrayOf(context, widget.get(name('Rect')))?.asArray() ?? []
      ).map((side) => numberOf(context, side));
      return (flags & NOT_SEEN) === 0 && x1 !== x2 && y1 !== y2 && pageOf(widget) !== undefined;
    });
    if (!seen) continue;
    if ([dict, ...widgets].some((one) => filled(textOf(context, one.get(name('TU')))))) continue;
    out.push({
      rule: 'field-name',
      message: `The field "${field.getName()}" has no description.`,
      page: (pageOf(seen) ?? 0) + 1,
      field: field.getName(),
    });
  }
  return out;
}

/** Everything but the pages. `described`: those with a picture that has a text. @internal */
export function documentIssues(pdf: PDFDocument): {
  readonly issues: AccessibilityIssue[];
  readonly checked: AccessibilityRule[];
  readonly described: ReadonlySet<number>;
} {
  const { context, catalog } = pdf;
  const issues: AccessibilityIssue[] = [];
  const checked: AccessibilityRule[] = ['title', 'language', 'tags'];
  if (!hasTitle(pdf)) issues.push({ rule: 'title', message: 'The document has no title.' });
  const language = textOf(context, catalog.get(name('Lang')))?.trim() ?? '';
  if (!LANGUAGE.test(language)) {
    issues.push({
      rule: 'language',
      message:
        language === ''
          ? 'The document does not say its language.'
          : `"${language}" is not the code of a language.`,
    });
  }
  let described: ReadonlySet<number> = new Set();
  const root = dictOf(context, catalog.get(name('StructTreeRoot')));
  const tree = root?.get(name('K'));
  if (!root || tree === undefined || arrayOf(context, tree)?.size() === 0) {
    issues.push({ rule: 'tags', message: 'The document has no tags.' });
  } else {
    const marked = dictOf(context, catalog.get(name('MarkInfo')))?.get(name('Marked'));
    if (String(resolve(context, marked)) !== 'true') {
      issues.push({ rule: 'tags', message: 'The document has tags, but does not say so.' });
    }
    const tags = new Tags(pdf, root);
    issues.push(...tags.issues);
    ({ described } = tags);
    checked.push('image-alt', 'heading-order', 'table-headers');
  }
  issues.push(...fieldIssues(pdf));
  checked.push('field-name');
  return { issues, checked, described };
}
