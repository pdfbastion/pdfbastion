/**
 * `exportXfdf()`: the annotations of a document as an XFDF file.
 */
import { type PdfSource, PdfBastionError } from '@pdfbastion/core';
import { type AnnotationData, openAnnotationData } from '@pdfbastion/core/internal';

import type { ExportXfdfOptions } from '../index.ts';
import { ALIGNMENTS, countList, EXCHANGED, FLAGS } from './format.ts';
import { escapeXml } from '@pdfbastion/core/internal';

/** Enough for any page, without the noise of floating-point arithmetic. */
const number = (value: number): string => String(Math.round(value * 10_000) / 10_000);
const list = (values: readonly number[]): string => values.map(number).join(',');

/** `x,y;x,y` */
function points(values: readonly number[]): string {
  const out: string[] = [];
  for (let i = 0; i + 1 < values.length; i += 2) out.push(list(values.slice(i, i + 2)));
  return out.join(';');
}

function flags(value: number): string {
  return FLAGS.filter((_, bit) => (value & (1 << bit)) !== 0).join(',');
}

type Attributes = Record<string, string | undefined>;

function element(tag: string, attributes: Attributes, content: string): string {
  const written = Object.entries(attributes)
    .filter((entry): entry is [string, string] => entry[1] !== undefined)
    .map(([key, value]) => ` ${key}="${escapeXml(value.replace(/\s+/g, ' '))}"`)
    .join('');
  return content === '' ? `<${tag}${written}/>` : `<${tag}${written}>${content}</${tag}>`;
}

/** What only some types have. `undefined` when the annotation lacks its shape. */
function shape(a: AnnotationData): { attributes: Attributes; content: string } | undefined {
  const border: Attributes = {
    width: number(a.borderWidth ?? 1),
    ...(a.dashes && a.dashes.length > 0 ? { style: 'dash', dashes: list(a.dashes) } : {}),
  };
  const [head, tail] = a.lineEndings ?? [];
  const endings: Attributes = { head, tail };
  const vertices = a.vertices ?? [];
  switch (a.type) {
    case 'highlight':
    case 'underline':
    case 'strikeout':
    case 'squiggly':
      if (!a.quadPoints || a.quadPoints.length < 8) return undefined;
      return { attributes: { coords: list(a.quadPoints) }, content: '' };
    case 'note':
      return {
        attributes: { icon: a.icon, state: a.state, statemodel: a.stateModel },
        content: '',
      };
    case 'freeText':
      return {
        attributes: { ...border, justification: ALIGNMENTS[a.alignment ?? 0] },
        content:
          a.defaultAppearance === undefined
            ? ''
            : element('defaultappearance', {}, escapeXml(a.defaultAppearance)),
      };
    case 'ink': {
      const paths = (a.paths ?? []).filter((path) => path.length >= 2);
      if (paths.length === 0) return undefined;
      const gestures = paths.map((path) => element('gesture', {}, points(path))).join('');
      return { attributes: border, content: element('inklist', {}, gestures) };
    }
    case 'square':
    case 'circle':
      return {
        attributes: {
          ...border,
          'interior-color': a.interiorColor,
          fringe: a.fringe && list(a.fringe),
        },
        content: '',
      };
    case 'line':
      if (vertices.length < 4) return undefined;
      return {
        attributes: {
          ...border,
          ...endings,
          'interior-color': a.interiorColor,
          start: list(vertices.slice(0, 2)),
          end: list(vertices.slice(2, 4)),
        },
        content: '',
      };
    default:
      if (vertices.length < 4) return undefined;
      return {
        attributes: {
          ...border,
          ...(a.type === 'polyLine' ? endings : {}),
          'interior-color': a.interiorColor,
        },
        content: element('vertices', {}, points(vertices)),
      };
  }
}

const TAGS: ReadonlyMap<string, string> = new Map(EXCHANGED.map(([type, tag]) => [type, tag]));

/** The XFDF file, and how many annotations of each type were left out. */
export function toXfdf(annotations: readonly AnnotationData[]): {
  xfdf: string;
  left: Map<string, number>;
} {
  const left = new Map<string, number>();
  const lines: string[] = [];
  for (const a of annotations) {
    const tag = TAGS.get(a.type);
    const own = tag === undefined ? undefined : shape(a);
    if (tag === undefined || !own) {
      left.set(a.type, (left.get(a.type) ?? 0) + 1);
      continue;
    }
    const contents =
      a.contents === undefined || a.contents === ''
        ? ''
        : element('contents', {}, escapeXml(a.contents.replace(/\r\n?/g, '\n')));
    const popup = a.popup
      ? element(
          'popup',
          {
            page: String(a.page - 1),
            rect: list(a.popup.rect),
            open: a.popup.open ? 'yes' : 'no',
          },
          '',
        )
      : '';
    lines.push(
      element(
        tag,
        {
          page: String(a.page - 1),
          rect: list(a.rect),
          name: a.name,
          title: a.author,
          subject: a.subject,
          date: a.modified,
          creationdate: a.created,
          color: a.color,
          opacity: a.opacity === undefined ? undefined : number(a.opacity),
          flags: flags(a.flags ?? 0),
          inreplyto: a.replyTo,
          replyType: a.replyTo !== undefined && a.grouped ? 'group' : undefined,
          ...own.attributes,
        },
        `${contents}${own.content}${popup}`,
      ),
    );
  }
  const body = lines.map((line) => `\n${line}`).join('');
  return {
    xfdf: `<?xml version="1.0" encoding="UTF-8"?>\n<xfdf xmlns="http://ns.adobe.com/xfdf/" xml:space="preserve">\n<annots>${body}\n</annots>\n</xfdf>\n`,
    left,
  };
}

/** @internal */
export async function writeXfdf(source: PdfSource, options: ExportXfdfOptions): Promise<string> {
  const types: unknown = options.types;
  if (
    types !== undefined &&
    !(Array.isArray(types) && types.every((type) => typeof type === 'string' && type !== ''))
  ) {
    throw new PdfBastionError('INVALID_ARGUMENT', 'exportXfdf(): `types` is a list of type names.');
  }
  const wanted = options.types && new Set(options.types);
  const all = await openAnnotationData(source, options.pages, options.signal);
  const { xfdf, left } = toXfdf(wanted ? all.filter((a) => wanted.has(a.type)) : all);
  if (left.size > 0) {
    options.onWarning?.({
      code: 'ANNOTATION_NOT_EXCHANGED',
      message: `Some annotations were not exported, because XFDF does not carry them between applications: ${countList(left)}.`,
    });
  }
  return xfdf;
}
