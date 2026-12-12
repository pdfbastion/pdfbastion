/**
 * Annotations as plain data, in the page's own user space: what an exchange format such as XFDF
 * needs. Loaded on first use.
 */
import type { PDFDict, PDFDocument, PDFObject, PDFPage } from '@cantoo/pdf-lib';

import { pageAnnotations } from './annotations.ts';
import { arrayOf, dictOf, name, nameOf, numberOf, textOf } from './objects.ts';

/** Every field is structured-cloneable. Numbers are in the page's user space (y up). @internal */
export interface AnnotationData {
  /** 1-based. */
  readonly page: number;
  readonly type: string;
  /** Left, bottom, right, top. */
  readonly rect: readonly number[];
  /** `/NM`, or for an annotation without one, a name made from its content (see `contentName`). */
  readonly name: string;
  readonly author?: string | undefined;
  readonly subject?: string | undefined;
  readonly contents?: string | undefined;
  /** PDF dates (`D:2026…`), as stored. */
  readonly modified?: string | undefined;
  readonly created?: string | undefined;
  /** `#rrggbb`. */
  readonly color?: string | undefined;
  readonly interiorColor?: string | undefined;
  readonly opacity?: number | undefined;
  /** `/F`. */
  readonly flags?: number | undefined;
  readonly borderWidth?: number | undefined;
  readonly dashes?: readonly number[] | undefined;
  /** Space between `rect` and the shape: left, top, right, bottom. */
  readonly fringe?: readonly number[] | undefined;
  /** Text markup: 8 numbers per quadrilateral. */
  readonly quadPoints?: readonly number[] | undefined;
  readonly paths?: readonly (readonly number[])[] | undefined;
  /** `line` (two points), `polygon` and `polyLine`. */
  readonly vertices?: readonly number[] | undefined;
  readonly lineEndings?: readonly string[] | undefined;
  readonly icon?: string | undefined;
  readonly defaultAppearance?: string | undefined;
  /** `/Q`: 0 left, 1 centered, 2 right. */
  readonly alignment?: number | undefined;
  /** Name of the annotation this one answers. */
  readonly replyTo?: string | undefined;
  /** Grouped with it rather than an answer. */
  readonly grouped?: boolean | undefined;
  readonly state?: string | undefined;
  readonly stateModel?: string | undefined;
  readonly popup?: { readonly rect: readonly number[]; readonly open: boolean } | undefined;
}

/** Types that are not comments on a page: form fields, and the windows of other annotations. */
const SKIPPED = new Set(['widget', 'popup']);

/**
 * A name for an annotation that has none: the same content on the same page gives the same name,
 * so it can be recognized later. 64-bit FNV-1a, in two halves.
 */
function contentName(parts: readonly unknown[]): string {
  const text = JSON.stringify(parts);
  let a = 0x811c9dc5;
  let b = 0xcbf29ce4;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    a = Math.imul(a ^ code, 0x01000193);
    b = Math.imul(b ^ (code + i), 0x01000193);
  }
  const hex = (value: number): string => (value >>> 0).toString(16).padStart(8, '0');
  return `pdfbastion-${hex(a)}${hex(b)}`;
}

/** An annotation, its data and the `/Annots` entry it comes from. @internal */
export interface ReadAnnotation {
  readonly data: AnnotationData;
  readonly dict: PDFDict;
  readonly index: number;
}

/** The annotations of one page. `number` is 1-based. @internal */
export function readPageAnnotations(
  pdf: PDFDocument,
  page: PDFPage,
  number: number,
): ReadAnnotation[] {
  const { context } = pdf;
  const numbers = (value: PDFObject | undefined): number[] | undefined =>
    arrayOf(context, value)
      ?.asArray()
      .map((item) => numberOf(context, item) ?? 0);

  const hexColor = (value: PDFObject | undefined): string | undefined => {
    const c = numbers(value)?.map((part) => Math.min(1, Math.max(0, part)));
    let rgb: number[];
    if (c?.length === 1) rgb = [c[0] ?? 0, c[0] ?? 0, c[0] ?? 0];
    else if (c?.length === 3) rgb = c;
    else if (c?.length === 4) rgb = c.slice(0, 3).map((ink) => (1 - ink) * (1 - (c[3] ?? 0)));
    else return undefined;
    const parts = rgb.map((part) =>
      Math.round(part * 255)
        .toString(16)
        .padStart(2, '0'),
    );
    return `#${parts.join('')}`;
  };

  const border = (dict: PDFDict): Pick<AnnotationData, 'borderWidth' | 'dashes'> => {
    const style = dictOf(context, dict.get(name('BS')));
    if (style) {
      const dashed = nameOf(context, style.get(name('S'))) === 'D';
      return {
        borderWidth: numberOf(context, style.get(name('W'))) ?? 1,
        dashes: dashed ? (numbers(style.get(name('D'))) ?? [3]) : undefined,
      };
    }
    const array = arrayOf(context, dict.get(name('Border')));
    return {
      borderWidth: numberOf(context, array?.get(2)) ?? 1,
      dashes: array && array.size() > 3 ? numbers(array.get(3)) : undefined,
    };
  };

  const used = new Map<string, number>();
  const names = new Map<PDFDict, string>();
  const nameOfAnnotation = (dict: PDFDict, type: string): string => {
    const known = names.get(dict) ?? textOf(context, dict.get(name('NM')));
    if (known !== undefined && known !== '') return known;
    const made = contentName([
      number,
      type,
      numbers(dict.get(name('Rect'))),
      textOf(context, dict.get(name('Contents'))) ?? '',
    ]);
    const count = (used.get(made) ?? 0) + 1;
    used.set(made, count);
    const unique = count === 1 ? made : `${made}-${count}`;
    names.set(dict, unique);
    return unique;
  };

  const listed = pageAnnotations(page, number).filter(({ type }) => !SKIPPED.has(type));
  // Names first: an answer may come before the annotation it answers.
  const named = listed.map((entry) => ({
    ...entry,
    name: nameOfAnnotation(entry.dict, entry.type),
  }));
  return named.map(({ dict, type, index, name: title }) => {
    const text = (key: string): string | undefined => textOf(context, dict.get(name(key)));
    const target = dictOf(context, dict.get(name('IRT')));
    const popup = dictOf(context, dict.get(name('Popup')));
    const line = numbers(dict.get(name('L')));
    const data: AnnotationData = {
      page: number,
      type,
      rect: (numbers(dict.get(name('Rect'))) ?? [0, 0, 0, 0]).slice(0, 4),
      name: title,
      author: text('T'),
      subject: text('Subj'),
      contents: text('Contents'),
      modified: text('M'),
      created: text('CreationDate'),
      color: hexColor(dict.get(name('C'))),
      interiorColor: hexColor(dict.get(name('IC'))),
      opacity: numberOf(context, dict.get(name('CA'))),
      flags: numberOf(context, dict.get(name('F'))) ?? 0,
      ...border(dict),
      fringe: numbers(dict.get(name('RD'))),
      quadPoints: numbers(dict.get(name('QuadPoints'))),
      paths: arrayOf(context, dict.get(name('InkList')))
        ?.asArray()
        .map((path) => numbers(path) ?? []),
      vertices: line ?? numbers(dict.get(name('Vertices'))),
      lineEndings: arrayOf(context, dict.get(name('LE')))
        ?.asArray()
        .map((ending) => nameOf(context, ending) ?? 'None'),
      icon: nameOf(context, dict.get(name('Name'))),
      defaultAppearance: text('DA'),
      alignment: numberOf(context, dict.get(name('Q'))),
      replyTo: target && (names.get(target) ?? textOf(context, target.get(name('NM')))),
      grouped: nameOf(context, dict.get(name('RT'))) === 'Group',
      state: text('State'),
      stateModel: text('StateModel'),
      popup: popup && {
        rect: numbers(popup.get(name('Rect'))) ?? [],
        open: popup.get(name('Open'))?.toString() === 'true',
      },
    };
    return { data, dict, index };
  });
}

/** The annotations of the selected pages (0-based indexes), without fields and popups. @internal */
export function annotationData(pdf: PDFDocument, indexes: readonly number[]): AnnotationData[] {
  return indexes.flatMap((index) =>
    readPageAnnotations(pdf, pdf.getPage(index), index + 1).map(({ data }) => data),
  );
}
