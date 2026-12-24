/**
 * `grayscale`: every color of the pages becomes a gray level. Text stays text and drawings stay
 * drawings: only colors change, in the content of pages, forms, patterns, gradients, images,
 * annotations and form fields.
 */
import type { PDFDict } from '@cantoo/pdf-lib';
import {
  PDFArray,
  type PDFContext,
  type PDFDocument,
  PDFHexString,
  type PDFObject,
  type PDFPage,
  PDFRawStream,
  PDFRef,
  PDFStream,
  PDFString,
} from '@cantoo/pdf-lib';
import type { OperationContext, OperationImplementation } from '@pdfbastion/core';
import {
  arrayOf,
  collectGarbage,
  dictOf,
  name,
  nameOf,
  numberOf,
  pageContentBytes,
  type PdfLibDocument,
  resolve,
  streamBytes,
  walkFields,
} from '@pdfbastion/core/internal/pdf-lib';

import { grayContent } from './gray/content.ts';
import { numbersOf } from './gray/functions.ts';
import { grayImage } from './gray/images.ts';
import { grayShading } from './gray/shadings.ts';
import { isImage, readSpace, spaceOfSize } from './gray/spaces.ts';

type Context = OperationContext<PdfLibDocument>;

/** Colors that could not be read, by kind. */
interface Left {
  images: number;
  others: number;
}

/** One walk over the document: each object is turned to gray once. */
class Walk {
  readonly #context: PDFContext;
  readonly #seen = new Set<PDFObject>();
  readonly #pages = new Map<string, PDFRef>();
  readonly left: Left = { images: 0, others: 0 };

  constructor(context: PDFContext) {
    this.#context = context;
  }

  #first(object: PDFObject | undefined): boolean {
    if (!object || this.#seen.has(object)) return false;
    this.#seen.add(object);
    return true;
  }

  #unknown = (): void => {
    this.left.others++;
  };

  page(page: PDFPage): void {
    const context = this.#context;
    const { node } = page;
    this.#group(node);
    node.delete(name('Thumb'));
    const contents = node.get(name('Contents'));
    const resources = node.Resources();
    if (contents) {
      // Pages may share their content, and their resources: then they also share the gray one.
      const shared = resources && context.getObjectRef(resources);
      const key = shared ? `${contents.toString()} ${shared.toString()}` : undefined;
      const known = key === undefined ? undefined : this.#pages.get(key);
      if (known) {
        node.set(name('Contents'), known);
      } else {
        const bytes = pageContentBytes(page);
        const gray = bytes && grayContent(context, bytes, resources, this.#unknown);
        if (!bytes) this.#unknown();
        if (gray) {
          const ref = context.register(context.flateStream(gray));
          node.set(name('Contents'), ref);
          if (key !== undefined) this.#pages.set(key, ref);
        }
      }
    }
    this.resources(resources);
  }

  /** What the resources of a page or form hold: other content, gradients, fonts, soft masks. */
  resources(resources: PDFDict | undefined): void {
    const context = this.#context;
    if (!resources || !this.#first(resources)) return;
    const each = (kind: string, visit: (value: PDFObject) => void): void => {
      const dict = dictOf(context, resources.get(name(kind)));
      for (const [, value] of dict?.entries() ?? []) visit(value);
    };
    each('XObject', (value) => {
      this.form(value, resources);
    });
    each('Pattern', (value) => {
      this.pattern(value, resources);
    });
    each('Shading', (value) => {
      this.shading(value, resources);
    });
    each('Font', (value) => {
      const font = dictOf(context, value);
      if (!font || nameOf(context, font.get(name('Subtype'))) !== 'Type3') return;
      if (!this.#first(font)) return;
      const own = dictOf(context, font.get(name('Resources'))) ?? resources;
      for (const [, glyph] of dictOf(context, font.get(name('CharProcs')))?.entries() ?? []) {
        this.#content(glyph, own);
      }
      this.resources(own);
    });
    each('ExtGState', (value) => {
      const mask = dictOf(context, dictOf(context, value)?.get(name('SMask')));
      if (!mask || !this.#first(mask)) return;
      const form = dictOf(context, mask.get(name('G')));
      const group = dictOf(context, form?.get(name('Group')));
      const space = readSpace(context, group?.get(name('CS')), resources);
      const backdrop = numbersOf(context, mask.get(name('BC')));
      if (space && backdrop && backdrop.length === space.size && space.size > 1) {
        mask.set(name('BC'), context.obj([space.gray(backdrop)]));
      }
      this.form(mask.get(name('G')), resources);
    });
  }

  form(value: PDFObject | undefined, parent: PDFDict | undefined): void {
    const dict = dictOf(this.#context, value);
    if (!dict || nameOf(this.#context, dict.get(name('Subtype'))) !== 'Form') return;
    this.#group(dict);
    this.#content(value, dictOf(this.#context, dict.get(name('Resources'))) ?? parent);
  }

  pattern(value: PDFObject, parent: PDFDict | undefined): void {
    const dict = dictOf(this.#context, value);
    if (!dict) return;
    if (numberOf(this.#context, dict.get(name('PatternType'))) === 2) {
      this.shading(dict.get(name('Shading')), parent);
    } else {
      this.#content(value, dictOf(this.#context, dict.get(name('Resources'))) ?? parent);
    }
  }

  shading(value: PDFObject | undefined, parent: PDFDict | undefined): void {
    const object = resolve(this.#context, value);
    if (!this.#first(object)) return;
    if (!grayShading(this.#context, value, parent)) this.#unknown();
  }

  /** The content of a form, pattern or glyph, written again in its place. */
  #content(value: PDFObject | undefined, resources: PDFDict | undefined): void {
    const context = this.#context;
    const stream = resolve(context, value);
    if (!(stream instanceof PDFStream) || !this.#first(stream)) return;
    const ref = value instanceof PDFRef ? value : context.getObjectRef(stream);
    const bytes = streamBytes(stream);
    const gray = bytes && grayContent(context, bytes, resources, this.#unknown);
    if (!bytes) this.#unknown();
    if (gray && ref) {
      const dict = stream.dict.clone(context);
      for (const key of ['DecodeParms', 'Length', 'DL']) dict.delete(name(key));
      dict.set(name('Filter'), name('FlateDecode'));
      const next = PDFRawStream.of(dict, context.flateStream(gray).getContents());
      context.assign(ref, next);
      this.#seen.add(next);
    }
    this.resources(resources);
  }

  /** Transparent objects are mixed in gray too. */
  #group(owner: PDFDict): void {
    const group = dictOf(this.#context, owner.get(name('Group')));
    if (group?.has(name('CS'))) group.set(name('CS'), name('DeviceGray'));
  }

  /** `[r g b]` or `[c m y k]`, as annotations and form fields write colors. */
  #color(dict: PDFDict | undefined, key: string): void {
    const color = dict && numbersOf(this.#context, dict.get(name(key)));
    const space = color && color.length > 1 ? spaceOfSize(color.length) : undefined;
    if (dict && color && space) dict.set(name(key), this.#context.obj([space.gray(color)]));
  }

  /** `/DA`: how a field or a text annotation writes its text, a small content stream. */
  #defaultAppearance(dict: PDFDict): void {
    const value = resolve(this.#context, dict.get(name('DA')));
    if (!(value instanceof PDFString || value instanceof PDFHexString)) return;
    const gray = grayContent(this.#context, value.asBytes(), undefined, this.#unknown);
    if (gray) dict.set(name('DA'), PDFString.of(new TextDecoder('latin1').decode(gray).trim()));
  }

  annotation(dict: PDFDict): void {
    if (!this.#first(dict)) return;
    const context = this.#context;
    this.#color(dict, 'C');
    this.#color(dict, 'IC');
    const look = dictOf(context, dict.get(name('MK')));
    this.#color(look, 'BC');
    this.#color(look, 'BG');
    this.#defaultAppearance(dict);
    for (const [, state] of dictOf(context, dict.get(name('AP')))?.entries() ?? []) {
      if (resolve(context, state) instanceof PDFStream) this.form(state, undefined);
      else
        for (const [, value] of dictOf(context, state)?.entries() ?? [])
          this.form(value, undefined);
    }
  }

  fields(pdf: PDFDocument): void {
    const context = this.#context;
    const form = dictOf(context, pdf.catalog.get(name('AcroForm')));
    if (!form) return;
    this.#defaultAppearance(form);
    walkFields(context, arrayOf(context, form.get(name('Fields'))), (node) => {
      this.#defaultAppearance(node);
    });
  }
}

/** @internal */
export const grayscale: OperationImplementation = {
  run: async (ctx) => {
    const context = ctx as Context;
    const pdf = context.doc.pdf;
    // Images and fonts added by earlier steps are only written to the document on flush.
    await pdf.flush();
    const walk = new Walk(pdf.context);
    for (const page of pdf.getPages()) {
      if (context.signal.aborted) return;
      walk.page(page);
      const annotations = page.node.Annots();
      for (const entry of annotations instanceof PDFArray ? annotations.asArray() : []) {
        const annotation = dictOf(pdf.context, entry);
        if (annotation) walk.annotation(annotation);
      }
    }
    walk.fields(pdf);
    for (const [ref, object] of pdf.context.enumerateIndirectObjects()) {
      if (context.signal.aborted) return;
      if (isImage(object) && !(await grayImage(pdf.context, ref, object))) walk.left.images++;
    }
    const { images, others } = walk.left;
    if (images + others > 0) {
      context.warn(
        'COLORS_NOT_CONVERTED',
        `${images + others} color${images + others === 1 ? '' : 's'} or image${images + others === 1 ? '' : 's'} could not be read, and stayed as in the original.`,
      );
    }
    if (!context.doc.incremental) collectGarbage(pdf);
  },
};
