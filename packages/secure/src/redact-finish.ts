/**
 * `redact`, second phase, on pdf-lib: what lies outside the page content.
 *
 * - Form fields whose value (or default value, or an option) matches are removed, with their
 *   widgets; so is a field whose widget sits in an area.
 * - Annotations in an area, or whose text matches, are removed with their popups.
 * - In every other string of the file (document information, bookmarks, tagged-PDF alternate
 *   texts, page labels…), the matched text is cut out.
 * - In XMP metadata, the matched text is cut out of the element contents.
 */
import {
  PDFArray,
  type PDFContext,
  PDFDict,
  PDFHexString,
  type PDFObject,
  PDFRef,
  PDFStream,
  PDFString,
} from '@cantoo/pdf-lib';
import type { OperationContext, OperationImplementation, Rect } from '@pdfbastion/core';
import { cutMatches, hasMatch, type SecureArgs, type TextMatcher } from '@pdfbastion/core/internal';
import {
  arrayOf,
  dictOf,
  name,
  nameOf,
  pageFrame,
  type PdfLibDocument,
  streamBytes,
  toPublicRect,
  walkFields,
} from '@pdfbastion/core/internal/pdf-lib';

import { removeAnnotations } from './annotations.ts';
import { redactMatchers } from './redact.ts';

/** Text keys of an annotation that readers show. */
const ANNOTATION_TEXT = ['Contents', 'T', 'Subj', 'RC'];
/** Value keys of a field. */
const FIELD_VALUES = ['V', 'DV', 'Opt'];

function text(value: PDFObject | undefined): string | undefined {
  return value instanceof PDFString || value instanceof PDFHexString
    ? value.decodeText()
    : undefined;
}

/** Every string inside a value (arrays and dictionaries included), resolved. */
function strings(context: PDFContext, value: PDFObject | undefined, depth = 0): string[] {
  const resolved = value instanceof PDFRef ? context.lookup(value) : value;
  const own = text(resolved);
  if (own !== undefined) return [own];
  if (depth > 4) return [];
  if (resolved instanceof PDFArray) {
    return resolved.asArray().flatMap((item) => strings(context, item, depth + 1));
  }
  return [];
}

const overlaps = (a: Rect, b: Rect): boolean =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/** Cuts matches out of every string held directly by `object`; returns how many changed. */
function cutStrings(
  object: PDFDict | PDFArray,
  patterns: readonly TextMatcher[],
  seen: Set<object>,
): number {
  if (seen.has(object)) return 0;
  seen.add(object);
  let changed = 0;
  const fix = (value: PDFObject): PDFObject | undefined => {
    const current = text(value);
    if (current !== undefined) {
      if (!hasMatch(current, patterns)) return undefined;
      changed++;
      return PDFHexString.fromText(cutMatches(current, patterns));
    }
    if (value instanceof PDFDict || value instanceof PDFArray)
      changed += cutStrings(value, patterns, seen);
    return undefined;
  };
  if (object instanceof PDFDict) {
    for (const [key, value] of object.entries()) {
      const replacement = fix(value);
      if (replacement) object.set(key, replacement);
    }
  } else {
    for (let i = 0; i < object.size(); i++) {
      const replacement = fix(object.get(i));
      if (replacement) object.set(i, replacement);
    }
  }
  return changed;
}

/** XMP packets: matched text cut out of element contents (markup is left alone). */
function cutXmp(context: PDFContext, patterns: readonly TextMatcher[]): number {
  let changed = 0;
  for (const [ref, object] of context.enumerateIndirectObjects()) {
    if (!(object instanceof PDFStream)) continue;
    if (nameOf(context, object.dict.get(name('Type'))) !== 'Metadata') continue;
    const bytes = streamBytes(object);
    if (!bytes) continue;
    const xml = new TextDecoder().decode(bytes);
    const cut = xml.replace(/>([^<]*)</g, (whole, content: string) =>
      hasMatch(content, patterns) ? `>${cutMatches(content, patterns)}<` : whole,
    );
    if (cut === xml) continue;
    changed++;
    context.assign(ref, context.stream(cut, { Type: 'Metadata', Subtype: 'XML' }));
  }
  return changed;
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

/** @internal */
export const redactFinish: OperationImplementation = {
  run: (ctx, raw) => {
    const context = ctx as OperationContext<PdfLibDocument>;
    const args = raw as SecureArgs<'redact'>;
    const { pdf } = context.doc;
    const objects = pdf.context;
    const patterns = redactMatchers(args);
    const pages = pdf.getPages();
    const areas = new Map<number, Rect[]>();
    for (const area of args.areas ?? []) {
      const index = area.page > 0 ? area.page - 1 : pages.length + area.page;
      areas.set(index, [...(areas.get(index) ?? []), area.rect]);
    }

    // Fields whose value matches.
    const fields = new Set<PDFDict>();
    const acroForm = dictOf(objects, pdf.catalog.get(name('AcroForm')));
    walkFields(objects, arrayOf(objects, acroForm?.get(name('Fields'))), (node) => {
      const values = FIELD_VALUES.flatMap((key) => strings(objects, node.get(name(key))));
      if (values.some((value) => hasMatch(value, patterns))) fields.add(node);
    });
    const inRemovedField = (annot: PDFDict): boolean => {
      for (let node: PDFDict | undefined = annot, depth = 0; node && depth < 64; depth++) {
        if (fields.has(node)) return true;
        node = dictOf(objects, node.get(name('Parent')));
      }
      return false;
    };

    // Annotations in an area, matching, or belonging to a removed field.
    const drop = new Set<PDFDict>();
    const widgetsInAreas = new Set<PDFDict>();
    for (const [index, page] of pages.entries()) {
      const pageAreas = areas.get(index) ?? [];
      const frame = pageFrame(page);
      const annots = arrayOf(objects, page.node.get(name('Annots')));
      for (let i = 0; i < (annots?.size() ?? 0); i++) {
        const annot = dictOf(objects, annots?.get(i));
        if (!annot) continue;
        const rect = arrayOf(objects, annot.get(name('Rect')))
          ?.asArray()
          .map((value) => objects.lookup(value))
          .map((value) =>
            value && 'asNumber' in value ? (value as { asNumber(): number }).asNumber() : 0,
          );
        let inArea = false;
        if (rect?.length === 4) {
          const [x1 = 0, y1 = 0, x2 = 0, y2 = 0] = rect;
          const box = toPublicRect(frame, {
            left: Math.min(x1, x2),
            bottom: Math.min(y1, y2),
            right: Math.max(x1, x2),
            top: Math.max(y1, y2),
          });
          inArea = pageAreas.some((area) => overlaps(area, box));
        }
        const matches = ANNOTATION_TEXT.some((key) =>
          strings(objects, annot.get(name(key))).some((value) => hasMatch(value, patterns)),
        );
        if (inArea || matches || inRemovedField(annot)) {
          drop.add(annot);
          if (nameOf(objects, annot.get(name('Subtype'))) === 'Widget') widgetsInAreas.add(annot);
        }
      }
    }
    // A widget that is a kid of a field takes the whole field with it.
    for (const widget of widgetsInAreas) {
      const parent = dictOf(objects, widget.get(name('Parent')));
      if (parent && !widget.has(name('T'))) fields.add(parent);
    }
    const annotationCount = removeAnnotations(pdf, (annot) => drop.has(annot), fields);

    // Strings everywhere else, then XMP.
    let stringCount = 0;
    if (patterns.length > 0) {
      const seen = new Set<object>();
      for (const [, object] of objects.enumerateIndirectObjects()) {
        if (object instanceof PDFDict || object instanceof PDFArray) {
          stringCount += cutStrings(object, patterns, seen);
        } else if (object instanceof PDFStream) {
          stringCount += cutStrings(object.dict, patterns, seen);
        }
      }
      const info = dictOf(objects, objects.trailerInfo.Info);
      if (info) stringCount += cutStrings(info, patterns, seen);
    }
    const xmpCount = patterns.length > 0 ? cutXmp(objects, patterns) : 0;

    const done: string[] = [];
    if (annotationCount > 0 || fields.size > 0) {
      done.push(
        `removed ${plural(annotationCount, 'annotation')}${fields.size > 0 ? ` and ${plural(fields.size, 'form field')}` : ''}`,
      );
    }
    if (stringCount > 0)
      done.push(`cut redacted text from ${plural(stringCount, 'string')} (metadata, bookmarks…)`);
    if (xmpCount > 0) done.push('cut redacted text from the XMP metadata');
    if (done.length > 0) {
      context.warn(
        'REDACTED_OUTSIDE_PAGES',
        `Outside the page content, redact ${done.join('; ')}.`,
      );
    }
    const names = dictOf(objects, pdf.catalog.get(name('Names')));
    if (names?.has(name('EmbeddedFiles'))) {
      context.warn(
        'ATTACHMENTS_NOT_REDACTED',
        'The document has attachments, which redact does not open: remove them with removeAttachments() or sanitize().',
      );
    }
    return Promise.resolve();
  },
};
