/**
 * Reads the annotations of an XFDF file into plain data. What is missing or makes no sense leaves
 * the annotation out; nothing is guessed.
 */
import { PdfBastionError } from '@pdfbastion/core';
import type { AnnotationData } from '@pdfbastion/core/internal';

import { ALIGNMENTS, EXCHANGED, type ExchangedType, FLAGS, LINE_ENDINGS } from './format.ts';
import { elements, parseXml, textContent, type XmlElement } from '@pdfbastion/core/internal';

/** An annotation of the file: `name` is empty when the file gives none. */
export interface XfdfAnnotation extends AnnotationData {
  readonly type: ExchangedType;
}

export interface XfdfContent {
  readonly annotations: XfdfAnnotation[];
  /** Left out, by element name. */
  readonly left: Map<string, number>;
  readonly hasFormValues: boolean;
}

/** Print flag: an annotation that says nothing is printed, as the ones `addAnnotations` makes. */
const PRINT = 1 << 2;
const MAX_COORDINATE = 1e6;
const TYPES: ReadonlyMap<string, ExchangedType> = new Map(
  EXCHANGED.map(([type, tag]) => [tag, type]),
);

/** The numbers of `1,2;3,4`; `undefined` when one is not a number. */
function numbers(value: string | undefined): number[] | undefined {
  if (value === undefined || value.trim() === '') return undefined;
  const out = value
    .trim()
    .split(/[\s,;]+/)
    .filter((part) => part !== '')
    .map(Number);
  return out.every((part) => Math.abs(part) <= MAX_COORDINATE) ? out : undefined;
}

function oneNumber(value: string | undefined, min: number, max: number): number | undefined {
  const parsed = value === undefined || value.trim() === '' ? NaN : Number(value);
  return parsed >= min && parsed <= max ? parsed : undefined;
}

const color = (value: string | undefined): string | undefined =>
  value !== undefined && /^#[0-9a-f]{6}$/i.test(value.trim()) ? value.trim() : undefined;

/** A PDF date as it is, or an ISO 8601 one converted. */
function date(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  if (/^D:\d{4}[\d+\-Z']*$/.test(value)) return value;
  const time = /^\d{4}-\d\d-\d\d/.test(value) ? Date.parse(value) : NaN;
  return Number.isNaN(time)
    ? undefined
    : `D:${new Date(time).toISOString().replace(/\D/g, '').slice(0, 14)}Z`;
}

/** Plain text of a rich text (XHTML) comment: one line per paragraph. */
function richText(element: XmlElement): string {
  const read = (node: XmlElement): string =>
    node.children
      .map((child) => {
        if (typeof child === 'string') return child;
        if (child.name === 'br') return '\n';
        return child.name === 'p' ? `${read(child)}\n` : read(child);
      })
      .join('');
  return read(element).trim();
}

function annotation(element: XmlElement, type: ExchangedType): XfdfAnnotation | undefined {
  const get = (key: string): string | undefined => element.attributes.get(key);
  const child = (name: string): XmlElement | undefined => elements(element, name)[0];
  const page = oneNumber(get('page'), 0, 1e7);
  const given = numbers(get('rect'));
  if (page === undefined || !Number.isInteger(page)) return undefined;

  const contents = child('contents');
  const rich = child('contents-richtext');
  const popup = child('popup');
  const popupRect = numbers(popup?.attributes.get('rect'));
  const flagNames = get('flags')
    ?.toLowerCase()
    .split(/[\s,]+/);
  const dashes = numbers(get('dashes'));
  const endings = [get('head'), get('tail')].map((name) =>
    name !== undefined && LINE_ENDINGS.includes(name) ? name : 'None',
  );
  const alignment = ALIGNMENTS.findIndex((name) => name === get('justification'));
  const fringe = numbers(get('fringe'));
  const common = {
    page: page + 1,
    type,
    name: get('name') ?? '',
    author: get('title'),
    subject: get('subject'),
    contents: contents ? textContent(contents) : rich && richText(rich),
    modified: date(get('date')),
    created: date(get('creationdate')),
    color: color(get('color')),
    opacity: oneNumber(get('opacity'), 0, 1),
    flags:
      flagNames === undefined
        ? PRINT
        : FLAGS.reduce((sum, name, bit) => (flagNames.includes(name) ? sum | (1 << bit) : sum), 0),
    replyTo: get('inreplyto'),
    grouped: get('replytype') === 'group',
    popup:
      popup && popupRect?.length === 4
        ? { rect: popupRect, open: popup.attributes.get('open') === 'yes' }
        : undefined,
  };
  const border = {
    borderWidth: oneNumber(get('width'), 0, 1000) ?? 1,
    dashes: get('style') === 'dash' ? (dashes ?? [3]) : undefined,
    interiorColor: color(get('interior-color')),
  };
  let rect: number[] | undefined;
  if (given?.length === 4) {
    const [x1 = 0, y1 = 0, x2 = 0, y2 = 0] = given;
    rect = [Math.min(x1, x2), Math.min(y1, y2), Math.max(x1, x2), Math.max(y1, y2)];
  }
  // Shapes made of points have their rectangle computed when they are drawn.
  const drawn = { ...common, rect: rect ?? [0, 0, 0, 0] };

  switch (type) {
    case 'highlight':
    case 'underline':
    case 'strikeout':
    case 'squiggly': {
      const quadPoints = numbers(get('coords'));
      if (!quadPoints || quadPoints.length === 0 || quadPoints.length % 8 !== 0) return undefined;
      return { ...drawn, quadPoints };
    }
    case 'ink': {
      const gestures = elements(child('inklist'), 'gesture');
      const paths = gestures.map((gesture) => numbers(textContent(gesture)));
      const valid = paths.filter(
        (path) => path !== undefined && path.length >= 2 && path.length % 2 === 0,
      ) as number[][];
      if (valid.length === 0 || valid.length !== paths.length) return undefined;
      return { ...drawn, ...border, paths: valid };
    }
    case 'line': {
      const start = numbers(get('start'));
      const end = numbers(get('end'));
      if (start?.length !== 2 || end?.length !== 2) return undefined;
      return { ...drawn, ...border, vertices: [...start, ...end], lineEndings: endings };
    }
    case 'polygon':
    case 'polyLine': {
      const list = child('vertices');
      const vertices = list && numbers(textContent(list));
      if (!vertices || vertices.length < 4 || vertices.length % 2 !== 0) return undefined;
      return {
        ...drawn,
        ...border,
        vertices,
        ...(type === 'polyLine' ? { lineEndings: endings } : {}),
      };
    }
    case 'square':
    case 'circle':
      if (!rect) return undefined;
      return { ...common, rect, ...border, fringe: fringe?.length === 4 ? fringe : undefined };
    case 'freeText': {
      const appearance = child('defaultappearance');
      if (!rect) return undefined;
      return {
        ...common,
        rect,
        ...border,
        defaultAppearance: appearance && textContent(appearance),
        alignment: alignment < 0 ? undefined : alignment,
      };
    }
    case 'note':
      if (!rect) return undefined;
      return {
        ...common,
        rect,
        icon: get('icon'),
        state: get('state'),
        stateModel: get('statemodel'),
      };
  }
}

/** Throws `INVALID_ARGUMENT` when the text is not an XFDF file. */
export function readXfdf(xfdf: string): XfdfContent {
  const root = parseXml(xfdf);
  if (root.name !== 'xfdf') {
    throw new PdfBastionError(
      'INVALID_ARGUMENT',
      `This is not an XFDF file: its root element is "${root.name}".`,
    );
  }
  const annotations: XfdfAnnotation[] = [];
  const left = new Map<string, number>();
  for (const element of elements(root, 'annots').flatMap((annots) => elements(annots))) {
    const type = TYPES.get(element.name);
    const read = type && annotation(element, type);
    if (read) annotations.push(read);
    else left.set(element.name, (left.get(element.name) ?? 0) + 1);
  }
  const hasFormValues = elements(root, 'fields').some((fields) => elements(fields).length > 0);
  return { annotations, left, hasFormValues };
}
