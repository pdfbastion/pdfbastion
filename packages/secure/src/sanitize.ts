/**
 * `sanitize`: remove what a document carries besides its visible content. Each part can be turned
 * off; links are kept unless `links: true`. Objects left unused are dropped when the file is
 * saved (the executor refuses incremental saves after `sanitize`, which would keep them).
 */
import {
  type PDFArray,
  type PDFContext,
  PDFDict,
  type PDFDocument,
  type PDFObject,
  PDFRef,
  PDFStream,
} from '@cantoo/pdf-lib';
import type { OperationContext, OperationImplementation } from '@pdfbastion/core';
import type { SecureArgs } from '@pdfbastion/core/internal';
import {
  arrayOf,
  dictOf,
  name,
  nameOf,
  pageContentBytes,
  type PdfLibDocument,
  scanJavaScript,
  streamBytes,
} from '@pdfbastion/core/internal/pdf-lib';

import {
  cutHiddenContent,
  type HiddenTest,
  hiddenLayerTest,
  replaceStream,
  resourcesOf,
} from './layers.ts';

type Options = { readonly [K in keyof SecureArgs<'sanitize'>]-?: boolean };

/** @internal */
export const SANITIZE_DEFAULTS: Options = {
  metadata: true,
  javascript: true,
  embeddedFiles: true,
  hiddenLayers: true,
  formActions: true,
  links: false,
  thumbnails: true,
  privateData: true,
};

/** Annotations that carry embedded files or media. */
const FILE_ANNOTATIONS = new Set(['FileAttachment', 'RichMedia', 'Sound', 'Movie']);
/** Open actions kept by `formActions`: they only move the view. */
const NAVIGATION = new Set(['GoTo']);

/** Every dictionary of the file: indirect objects and stream dictionaries. */
function allDicts(context: PDFContext): PDFDict[] {
  const out: PDFDict[] = [];
  for (const [, object] of context.enumerateIndirectObjects()) {
    if (object instanceof PDFDict) out.push(object);
    else if (object instanceof PDFStream) out.push(object.dict);
  }
  return out;
}

function deleteKeys(dicts: readonly PDFDict[], keys: readonly string[]): void {
  for (const dict of dicts) for (const key of keys) dict.delete(name(key));
}

/** Cuts hidden content out of pages, form XObjects and annotation appearances. */
function removeHiddenLayers(pdf: PDFDocument, hidden: HiddenTest): void {
  const context = pdf.context;
  const done = new Set<PDFObject>();
  const cleanXObject = (ref: PDFObject, parentResources: PDFDict | undefined): void => {
    if (!(ref instanceof PDFRef) || done.has(ref)) return;
    done.add(ref);
    const stream = context.lookup(ref);
    if (!(stream instanceof PDFStream)) return;
    if (nameOf(context, stream.dict.get(name('Subtype'))) !== 'Form') return;
    const bytes = streamBytes(stream);
    if (!bytes) return;
    const resources = dictOf(context, stream.dict.get(name('Resources'))) ?? parentResources;
    const cut = cutHiddenContent(
      bytes,
      context,
      resourcesOf(context, resources),
      hidden,
      (child) => {
        cleanXObject(child, resources);
      },
    );
    if (cut) replaceStream(context, ref, stream, cut);
  };
  for (const page of pdf.getPages()) {
    const bytes = pageContentBytes(page);
    if (!bytes) continue;
    const resources = page.node.Resources();
    const cut = cutHiddenContent(
      bytes,
      context,
      resourcesOf(context, resources),
      hidden,
      (child) => {
        cleanXObject(child, resources);
      },
    );
    if (cut) page.node.set(name('Contents'), context.register(context.flateStream(cut)));
  }
  // A hidden XObject is no longer drawn but may still be named in resources: empty it.
  for (const [ref, object] of context.enumerateIndirectObjects()) {
    if (!(object instanceof PDFStream) || !hidden(object.dict.get(name('OC')))) continue;
    if (nameOf(context, object.dict.get(name('Type'))) === 'OCG') continue;
    context.assign(
      ref,
      context.stream('', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 0, 0] }),
    );
  }
  // Annotation appearances are form XObjects too.
  for (const page of pdf.getPages()) {
    const annots = arrayOf(context, page.node.get(name('Annots')));
    for (let i = 0; i < (annots?.size() ?? 0); i++) {
      const ap = dictOf(context, dictOf(context, annots?.get(i))?.get(name('AP')));
      for (const value of ap?.values() ?? []) {
        if (value instanceof PDFRef) cleanXObject(value, undefined);
        else {
          for (const state of dictOf(context, value)?.values() ?? []) {
            cleanXObject(state, undefined);
          }
        }
      }
    }
  }
}

/** Removes the annotations `drop` selects from every page, and widgets from the form. */
function removeAnnotations(pdf: PDFDocument, drop: (annot: PDFDict) => boolean): void {
  const context = pdf.context;
  const removed = new Set<PDFDict>();
  for (const page of pdf.getPages()) {
    const annots = arrayOf(context, page.node.get(name('Annots')));
    if (!annots) continue;
    const kept: PDFObject[] = [];
    const entries = annots.asArray();
    for (const entry of entries) {
      const annot = dictOf(context, entry);
      if (annot && drop(annot)) removed.add(annot);
    }
    for (const entry of entries) {
      const annot = dictOf(context, entry);
      if (!annot) continue;
      // A popup goes with the annotation it belongs to.
      const parent = dictOf(context, annot.get(name('Parent')));
      if (removed.has(annot)) continue;
      if (
        nameOf(context, annot.get(name('Subtype'))) === 'Popup' &&
        parent &&
        removed.has(parent)
      ) {
        removed.add(annot);
        continue;
      }
      kept.push(entry);
    }
    if (kept.length !== entries.length) page.node.set(name('Annots'), context.obj(kept));
  }
  if (removed.size === 0) return;
  const acroForm = dictOf(context, pdf.catalog.get(name('AcroForm')));
  const prune = (array: PDFArray | undefined, depth: number): PDFArray | undefined => {
    if (!array || depth > 64) return array;
    const kept: PDFObject[] = [];
    for (const entry of array.asArray()) {
      const node = dictOf(context, entry);
      if (!node || removed.has(node)) continue;
      const kids = arrayOf(context, node.get(name('Kids')));
      if (kids) {
        const left = prune(kids, depth + 1);
        if (!left || left.size() === 0) continue;
        node.set(name('Kids'), left);
      }
      kept.push(entry);
    }
    return context.obj(kept);
  };
  const fields = prune(arrayOf(context, acroForm?.get(name('Fields'))), 0);
  if (acroForm && fields) acroForm.set(name('Fields'), fields);
}

/** @internal */
export function sanitizeDocument(doc: PdfLibDocument, options: Options): void {
  const { pdf } = doc;
  const context = pdf.context;
  const catalog = pdf.catalog;
  const names = dictOf(context, catalog.get(name('Names')));
  const acroForm = dictOf(context, catalog.get(name('AcroForm')));

  if (options.hiddenLayers) {
    const hidden = hiddenLayerTest(pdf);
    if (hidden) {
      removeHiddenLayers(pdf, hidden);
      removeAnnotations(pdf, (annot) => hidden(annot.get(name('OC'))));
      catalog.delete(name('OCProperties'));
    }
  }
  if (options.javascript) {
    scanJavaScript(pdf, true);
    // XFA forms carry their own scripts; the AcroForm fields stay.
    acroForm?.delete(name('XFA'));
    catalog.delete(name('NeedsRendering'));
  }
  if (options.formActions) {
    catalog.delete(name('AA'));
    const open = dictOf(context, catalog.get(name('OpenAction')));
    if (open && !NAVIGATION.has(nameOf(context, open.get(name('S'))) ?? '')) {
      catalog.delete(name('OpenAction'));
    }
    for (const page of pdf.getPages()) {
      page.node.delete(name('AA'));
      const annots = arrayOf(context, page.node.get(name('Annots')));
      for (let i = 0; i < (annots?.size() ?? 0); i++) {
        const annot = dictOf(context, annots?.get(i));
        if (nameOf(context, annot?.get(name('Subtype'))) !== 'Widget') continue;
        annot?.delete(name('A'));
        annot?.delete(name('AA'));
      }
    }
    const stack = (arrayOf(context, acroForm?.get(name('Fields')))?.asArray() ?? []).slice();
    const seen = new Set<PDFDict>();
    while (stack.length > 0) {
      const node = dictOf(context, stack.pop());
      if (!node || seen.has(node)) continue;
      seen.add(node);
      node.delete(name('A'));
      node.delete(name('AA'));
      stack.push(...(arrayOf(context, node.get(name('Kids')))?.asArray() ?? []));
    }
  }
  if (options.embeddedFiles || options.links) {
    removeAnnotations(pdf, (annot) => {
      const subtype = nameOf(context, annot.get(name('Subtype'))) ?? '';
      return (
        (options.embeddedFiles && FILE_ANNOTATIONS.has(subtype)) ||
        (options.links && subtype === 'Link')
      );
    });
  }
  if (options.embeddedFiles) {
    names?.delete(name('EmbeddedFiles'));
    catalog.delete(name('Collection'));
    deleteKeys(allDicts(context), ['AF']);
  }
  if (options.thumbnails) {
    for (const page of pdf.getPages()) page.node.delete(name('Thumb'));
  }
  if (options.privateData) deleteKeys(allDicts(context), ['PieceInfo', 'LastModified']);
  if (options.metadata) {
    deleteKeys(allDicts(context), ['Metadata']);
    const info = dictOf(context, context.trailerInfo.Info);
    for (const key of info?.keys() ?? []) info?.delete(key);
    // Saving would write a new modification date otherwise.
    doc.modificationDateSet = true;
  }
}

/** @internal */
export const sanitize: OperationImplementation = {
  run: async (ctx, raw) => {
    const { doc } = ctx as OperationContext<PdfLibDocument>;
    const args = raw as SecureArgs<'sanitize'>;
    // Images and fonts added by earlier steps are only written to the document on flush.
    await doc.pdf.flush();
    const options = Object.fromEntries(
      Object.entries(SANITIZE_DEFAULTS).map(([key, value]) => [
        key,
        args[key as keyof Options] ?? value,
      ]),
    ) as unknown as Options;
    sanitizeDocument(doc, options);
  },
};
