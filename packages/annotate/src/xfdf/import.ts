/**
 * `importXfdf`: adds the annotations of an XFDF file, with appearances drawn by the library.
 */
import {
  fill,
  type PDFDocument,
  type PDFPage,
  PDFRef,
  popGraphicsState,
  pushGraphicsState,
  rectangle,
  setFillingRgbColor,
  setGraphicsState,
  setLineWidth,
  setStrokingRgbColor,
  stroke,
} from '@cantoo/pdf-lib';
import type { OperationContext, OperationImplementation } from '@pdfbastion/core';
import type { AnnotateArgs } from '@pdfbastion/core/internal';
import {
  AppearanceCanvas,
  drawTextBlock,
  layoutText,
  loadFont,
  name,
  pageAnnotations,
  type PageAnnotation,
  type PdfLibDocument,
  pdfColor,
  readPageAnnotations,
  toPublicRect,
  type UserRect,
} from '@pdfbastion/core/internal/pdf-lib';

import { DEFAULT_COLORS, drawNoteIcon, NOTE_COLOR, rectArray, text } from '../add.ts';
import { annotsOf, removeFromPage } from '../annotations.ts';
import { drawShape } from './draw.ts';
import { countList, EXCHANGED } from './format.ts';
import { readXfdf, type XfdfAnnotation } from './read.ts';

type Context = OperationContext<PdfLibDocument>;
type Entries = Record<string, unknown>;

const SUBTYPES: ReadonlyMap<string, string> = new Map(
  EXCHANGED.map(([type, , subtype]) => [type, subtype]),
);
/** Colors of the annotations that cannot go without one. */
const COLORS: Readonly<Record<string, string>> = {
  ...DEFAULT_COLORS,
  squiggly: '#ff0000',
  line: '#000000',
  polyLine: '#000000',
};
const FREE_TEXT_PADDING = 2;
const FREE_TEXT_SIZE = 12;

const userRect = ([left = 0, bottom = 0, right = 0, top = 0]: readonly number[]): UserRect => ({
  left,
  bottom,
  right,
  top,
});

function colorArray(color: string): [number, number, number] {
  const { red, green, blue } = pdfColor(color as `#${string}`).color;
  return [red, green, blue];
}

const hex = (parts: readonly number[]): string =>
  `#${parts
    .map((part) =>
      Math.round(Math.min(1, Math.max(0, part)) * 255)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;

/** Font, size and color of a default appearance string such as `0 0 1 rg /Helv 12 Tf`. */
function textStyle(appearance = ''): {
  font: 'Helvetica' | 'Times-Roman' | 'Courier';
  size: number;
  color: string;
} {
  const font = /\/(\S+)\s+([\d.]+)\s+Tf/.exec(appearance);
  const size = Number(font?.[2]);
  const family = font?.[1] ?? '';
  const paint = /((?:[\d.]+\s+){1,4})(g|rg|k)(?=\s|$)/.exec(appearance);
  const parts = (paint?.[1] ?? '').trim().split(/\s+/).map(Number);
  let color = '#000000';
  if (parts.every(Number.isFinite)) {
    const [a = 0, b = 0, c = 0, k = 0] = parts;
    if (paint?.[2] === 'g') color = hex([a, a, a]);
    else if (paint?.[2] === 'rg') color = hex([a, b, c]);
    else if (paint?.[2] === 'k') color = hex([a, b, c].map((ink) => (1 - ink) * (1 - k)));
  }
  return {
    font: /^Ti/i.test(family) ? 'Times-Roman' : /^Cour?/i.test(family) ? 'Courier' : 'Helvetica',
    size: size > 0 && size <= 1000 ? size : FREE_TEXT_SIZE,
    color,
  };
}

/**
 * The appearance of a free text, and its entries. No appearance when the standard fonts lack one
 * of its characters: readers then draw the text themselves, or not at all.
 */
async function freeText(
  ctx: Context,
  page: PDFPage,
  a: XfdfAnnotation,
): Promise<{ rect: UserRect; appearance: PDFRef | undefined; entries: Entries }> {
  const { pdf } = ctx.doc;
  const contents = a.contents ?? '';
  const rect = userRect(a.rect);
  const { font, size, color } = textStyle(a.defaultAppearance);
  const loaded = await loadFont(ctx, font);
  const drawable = [...contents].every(
    (char) => char === '\n' || char === '\r' || loaded.characters.has(char.codePointAt(0) ?? 0),
  );
  const key = font === 'Courier' ? 'Cour' : font === 'Times-Roman' ? 'TiRo' : 'Helv';
  const entries = {
    DA: `/${key} ${size} Tf ${colorArray(color).join(' ')} rg`,
    ...(a.alignment === undefined ? {} : { Q: a.alignment }),
  };
  if (!drawable) return { rect, appearance: undefined, entries };

  const canvas = new AppearanceCanvas(pdf, page);
  const area = toPublicRect(canvas.frame, rect);
  const border = a.borderWidth ?? 1;
  const opacity = a.opacity ?? 1;
  const state = canvas.opacity(opacity);
  const box = rectangle(
    area.x + border / 2,
    canvas.up(area.y + area.height) + border / 2,
    Math.max(0, area.width - border),
    Math.max(0, area.height - border),
  );
  canvas.push(pushGraphicsState(), setLineWidth(border));
  if (state) canvas.push(setGraphicsState(state));
  if (a.color !== undefined) canvas.push(setFillingRgbColor(...colorArray(a.color)), box, fill());
  if (border > 0) canvas.push(setStrokingRgbColor(...colorArray(color)), box, stroke());
  canvas.push(popGraphicsState());
  const padding = FREE_TEXT_PADDING + border;
  const width = Math.max(1, area.width - 2 * padding);
  const block = layoutText(loaded.font, contents, size, { maxWidth: width });
  drawTextBlock(canvas, loaded.font, block, {
    left: area.x + padding,
    top: area.y + padding,
    boxWidth: width,
    align: (['left', 'center', 'right'] as const)[a.alignment ?? 0],
    color: color as `#${string}`,
    opacity,
  });
  return { rect, appearance: canvas.finish(rect), entries };
}

function noteAppearance(pdf: PDFDocument, page: PDFPage, a: XfdfAnnotation): PDFRef {
  const canvas = new AppearanceCanvas(pdf, page);
  const rect = userRect(a.rect);
  const state = canvas.opacity(a.opacity ?? 1);
  if (state) canvas.push(setGraphicsState(state));
  drawNoteIcon(canvas, toPublicRect(canvas.frame, rect), a.color ?? NOTE_COLOR);
  return canvas.finish(rect);
}

/** The entries of the dictionary that do not depend on the type. */
function commonEntries(a: XfdfAnnotation, color: string | undefined): Entries {
  const optional = {
    T: a.author,
    Subj: a.subject,
    Contents: a.contents,
    M: a.modified,
    CreationDate: a.created,
    State: a.state,
    StateModel: a.stateModel,
  };
  const entries: Entries = {
    ...(color === undefined ? {} : { C: colorArray(color) }),
    ...(a.opacity === undefined || a.opacity >= 1 ? {} : { CA: a.opacity }),
  };
  for (const [key, value] of Object.entries(optional)) {
    if (value !== undefined) entries[key] = text(value);
  }
  return entries;
}

function borderEntries(a: XfdfAnnotation): Entries {
  return { BS: { W: a.borderWidth ?? 1, ...(a.dashes ? { S: 'D', D: a.dashes } : { S: 'S' }) } };
}

/** The entries that give the shape of each type. */
function shapeEntries(a: XfdfAnnotation): Entries {
  const interior = a.interiorColor === undefined ? {} : { IC: colorArray(a.interiorColor) };
  const endings = a.lineEndings ? { LE: a.lineEndings } : {};
  switch (a.type) {
    case 'ink':
      return { ...borderEntries(a), InkList: a.paths };
    case 'line':
      return { ...borderEntries(a), ...interior, ...endings, L: a.vertices };
    case 'polygon':
    case 'polyLine':
      return { ...borderEntries(a), ...interior, ...endings, Vertices: a.vertices };
    case 'square':
    case 'circle':
      return { ...borderEntries(a), ...interior, ...(a.fringe ? { RD: a.fringe } : {}) };
    case 'freeText':
      return borderEntries(a);
    case 'note':
      return { Name: /^[A-Za-z0-9]+$/.test(a.icon ?? '') ? a.icon : 'Comment', Open: false };
    default:
      return { QuadPoints: a.quadPoints };
  }
}

/** The annotations of the document by name, with where they are. */
interface Existing {
  readonly page: PDFPage;
  readonly annotation: PageAnnotation;
}

function existingByName(pdf: PDFDocument): Map<string, Existing> {
  const out = new Map<string, Existing>();
  const types = new Set<string>(EXCHANGED.map(([type]) => type));
  pdf.getPages().forEach((page, index) => {
    const listed = new Map(pageAnnotations(page, index + 1).map((a) => [a.index, a]));
    for (const { data, index: position } of readPageAnnotations(pdf, page, index + 1)) {
      const annotation = listed.get(position);
      if (!annotation || !types.has(data.type) || out.has(data.name)) continue;
      out.set(data.name, { page, annotation });
    }
  });
  return out;
}

/** @internal */
export const importXfdf: OperationImplementation = {
  run: async (ctx, raw) => {
    const context = ctx as Context;
    const args = raw as AnnotateArgs<'importXfdf'>;
    const { pdf } = context.doc;
    const content = readXfdf(args.xfdf);
    const pages = pdf.getPages();
    const present = content.annotations.filter((a) => a.page <= pages.length);
    const beyond = content.annotations.length - present.length;

    // References first: an answer may come before the annotation it answers, and an annotation
    // that replaces another one keeps its reference, so existing answers still point to it.
    const existing = existingByName(pdf);
    const byName = new Map<string, PDFRef>();
    const replaced = new Map<PDFPage, PageAnnotation[]>();
    const items = present.map((a) => {
      const old = a.name === '' || byName.has(a.name) ? undefined : existing.get(a.name);
      const replace = old !== undefined && args.replace !== false;
      if (replace) {
        replaced.set(old.page, [...(replaced.get(old.page) ?? []), old.annotation]);
      }
      const entry = old?.annotation.entry;
      const ref = replace && entry instanceof PDFRef ? entry : pdf.context.nextRef();
      // Two annotations of a page cannot have the same name: the one already there keeps it.
      const named = a.name !== '' && !byName.has(a.name) && (replace || old === undefined);
      if (a.name !== '' && !byName.has(a.name)) byName.set(a.name, ref);
      return { a, ref, named };
    });
    for (const [page, annotations] of replaced) removeFromPage(page, annotations);

    let undrawn = 0;
    for (const { a, ref, named } of items) {
      if (context.signal.aborted) return;
      const page = pages[a.page - 1];
      if (!page) continue;
      const color = a.color ?? COLORS[a.type];
      let rect: UserRect;
      let appearance: PDFRef | undefined;
      let own: Entries = {};
      if (a.type === 'freeText') {
        ({ rect, appearance, entries: own } = await freeText(context, page, a));
        if (!appearance) undrawn += 1;
      } else if (a.type === 'note') {
        rect = userRect(a.rect);
        appearance = noteAppearance(pdf, page, a);
      } else {
        ({ rect, appearance } = drawShape(pdf, page, a, color));
      }
      const target = a.replyTo === undefined ? undefined : byName.get(a.replyTo);
      const old = a.replyTo === undefined ? undefined : existing.get(a.replyTo)?.annotation.entry;
      const parent = target ?? (old instanceof PDFRef ? old : undefined);
      const entries: Entries = {
        Type: 'Annot',
        Subtype: SUBTYPES.get(a.type),
        Rect: rectArray(rect),
        F: a.flags ?? 0,
        P: page.ref,
        ...(appearance ? { AP: { N: appearance } } : {}),
        ...(named ? { NM: text(a.name) } : {}),
        ...commonEntries(a, color),
        ...shapeEntries(a),
        ...own,
        ...(parent && parent !== ref ? { IRT: parent, RT: a.grouped ? 'Group' : 'R' } : {}),
      };
      // The engine does not export the type of these literals.
      const dict = pdf.context.obj(entries as Record<string, string>);
      pdf.context.assign(ref, dict);
      const annots = annotsOf(page);
      annots.push(ref);
      if (a.popup) {
        const popup = pdf.context.register(
          pdf.context.obj({
            Type: 'Annot',
            Subtype: 'Popup',
            Rect: [...a.popup.rect],
            Open: a.popup.open,
            Parent: ref,
          }),
        );
        dict.set(name('Popup'), popup);
        annots.push(popup);
      }
    }

    const left = new Map(content.left);
    if (beyond > 0) left.set('on pages the document does not have', beyond);
    if (left.size > 0) {
      context.warn(
        'ANNOTATION_NOT_EXCHANGED',
        `Some annotations of the XFDF file were not imported, because they are not supported or not valid: ${countList(left)}.`,
      );
    }
    if (undrawn > 0) {
      context.warn(
        'ANNOTATION_NOT_DRAWN',
        `${undrawn} free text annotation(s) use characters the standard PDF fonts do not have: they were added, but some readers may not show them.`,
      );
    }
    if (content.hasFormValues) {
      context.warn(
        'FORM_VALUES_IGNORED',
        'The XFDF file also holds form values: they were not used. Set them with fillForm().',
      );
    }
  },
};
