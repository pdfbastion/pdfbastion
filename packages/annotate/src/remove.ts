/**
 * `removeAnnotations` and `flattenAnnotations`. Form fields (widget annotations) are never
 * touched: they belong to the form (`@pdfbastion/forms`).
 */
import {
  concatTransformationMatrix,
  drawObject,
  PDFDict,
  PDFName,
  type PDFPage,
  PDFRef,
  PDFStream,
  popGraphicsState,
  pushGraphicsState,
} from '@cantoo/pdf-lib';
import {
  type OperationContext,
  type OperationImplementation,
  PdfBastionError,
} from '@pdfbastion/core';
import type { AnnotateArgs } from '@pdfbastion/core/internal';
import {
  appearancePlacement,
  PageCanvas,
  type PdfLibDocument,
  resolvePages,
} from '@pdfbastion/core/internal/pdf-lib';

import { isHidden, type PageAnnotation, pageAnnotations, removeFromPage } from './annotations.ts';

type Context = OperationContext<PdfLibDocument>;
type Pages = AnnotateArgs<'flattenAnnotations'>['pages'];

/** Never removed nor flattened here. */
const FORM = 'widget';
/** Removed with their parent annotation. */
const POPUP = 'popup';

function selectedPages(ctx: Context, pages: Pages): number[] {
  const indexes = resolvePages(pages ?? 'all', ctx.doc.pdf.getPageCount());
  return [...new Set(indexes)].sort((a, b) => a - b);
}

/** @internal */
export const removeAnnotations: OperationImplementation = {
  run: (ctx, raw) => {
    const context = ctx as Context;
    const args = raw as AnnotateArgs<'removeAnnotations'>;
    if (args.types?.includes(FORM)) {
      throw new PdfBastionError(
        'INVALID_ARGUMENT',
        'removeAnnotations does not remove form fields ("widget"): flatten the form with flattenForm instead.',
        { details: { type: FORM } },
      );
    }
    const types = args.types && new Set(args.types);
    const ids = args.ids && new Set(args.ids);
    const found = new Set<string>();
    const pages = context.doc.pdf.getPages();
    for (const index of selectedPages(context, args.pages)) {
      const page = pages[index];
      if (!page) continue;
      const removed = pageAnnotations(page, index + 1).filter((annotation) => {
        if (annotation.type === FORM || annotation.type === POPUP) return false;
        if (types && !types.has(annotation.type)) return false;
        if (ids && !ids.has(annotation.id)) return false;
        found.add(annotation.id);
        return true;
      });
      removeFromPage(page, removed);
    }
    const missing = ids ? [...ids].filter((id) => !found.has(id)) : [];
    if (missing.length > 0) {
      context.warn(
        'ANNOTATION_NOT_FOUND',
        `No annotation matched ${missing.length === 1 ? 'the id' : 'the ids'} ${missing.map((id) => `"${id}"`).join(', ')} on the selected pages.`,
      );
    }
    return Promise.resolve();
  },
};

/** The normal appearance stream to draw: `/AP /N`, or its `/AS` state. */
function normalAppearance(annotation: PageAnnotation): PDFRef | undefined {
  const ap = annotation.dict.lookupMaybe(PDFName.of('AP'), PDFDict);
  const normal = ap?.get(PDFName.of('N'));
  if (normal instanceof PDFRef) return normal;
  const states = ap?.lookupMaybe(PDFName.of('N'), PDFDict);
  const state = annotation.dict.lookupMaybe(PDFName.of('AS'), PDFName);
  const chosen = state ? states?.get(state) : undefined;
  return chosen instanceof PDFRef ? chosen : undefined;
}

/** Draw the page's annotations into its content and remove them; returns those kept. */
function flattenPage(context: Context, page: PDFPage, pageNumber: number): number {
  const canvas = new PageCanvas(context.doc.pdf, page, { userSpace: true });
  const flattened: PageAnnotation[] = [];
  let kept = 0;
  for (const annotation of pageAnnotations(page, pageNumber)) {
    if (annotation.type === FORM || annotation.type === POPUP || annotation.type === 'link') {
      continue;
    }
    if (isHidden(annotation.dict)) {
      flattened.push(annotation);
      continue;
    }
    const ref = normalAppearance(annotation);
    const form = ref && context.doc.pdf.context.lookupMaybe(ref, PDFStream);
    const matrix = form && appearancePlacement(annotation.dict, form);
    if (!ref || !matrix) {
      kept++;
      continue;
    }
    canvas.push(
      pushGraphicsState(),
      concatTransformationMatrix(...matrix),
      drawObject(canvas.formName(ref)),
      popGraphicsState(),
    );
    flattened.push(annotation);
  }
  canvas.finish();
  removeFromPage(page, flattened);
  return kept;
}

/** @internal */
export const flattenAnnotations: OperationImplementation = {
  run: (ctx, raw) => {
    const context = ctx as Context;
    const args = raw as AnnotateArgs<'flattenAnnotations'>;
    const pages = context.doc.pdf.getPages();
    for (const index of selectedPages(context, args.pages)) {
      if (context.signal.aborted) break;
      const page = pages[index];
      if (!page) continue;
      const kept = flattenPage(context, page, index + 1);
      if (kept > 0) {
        context.warn(
          'ANNOTATION_NOT_FLATTENED',
          `${kept} annotation${kept === 1 ? ' has' : 's have'} no appearance to draw and ${kept === 1 ? 'was' : 'were'} kept.`,
          index + 1,
        );
      }
    }
    return Promise.resolve();
  },
};
