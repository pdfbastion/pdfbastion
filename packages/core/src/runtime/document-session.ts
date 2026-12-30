/**
 * An open document (`openDocument()`), where it lives: in its own worker, or on the calling
 * thread when workers are off. PDFium renders pages and reads text; pdf-lib, opened on first
 * need, reads the info, form, annotations, attachments, bookmarks, layers and page
 * labels.
 */
import * as z from 'zod/mini';

import type {
  Annotation,
  Bookmark,
  FormField,
  Layer,
  PersonalDataHit,
  SearchHit,
} from '../api/document.ts';
import type { AccessibilityReport } from '../api/accessibility.ts';
import type { FormValues, PersonalDataType } from '../api/operations.ts';
import type { PageNumber } from '../api/pages.ts';
import type { DocumentInfo, OutputFile, PageInfo, RenderedPage, TextRun } from '../api/results.ts';
import { getConfig } from '../config.ts';
import type { PdfLibDocument } from '../engines/pdf-lib/document.ts';
import type { AnnotationData } from '../engines/pdf-lib/annotation-data.ts';
import type { StoredSignature } from '../engines/pdf-lib/reads.ts';
import { pageInfo, pdfiumAdapter, type PdfiumDocument } from '../engines/pdfium/adapter.ts';
import { PdfBastionError } from '../errors.ts';
import { explain, problemText } from '../recipe/explain.ts';
import { imagesOutputOptions } from './execute.ts';
import type { PageBitmap } from './open-input.ts';
import { pageIndex, resolvePages, type SelectionLike } from './pages.ts';
import type { ImagesOptions } from './render.ts';

/** A call on an open document; every field is structured-cloneable. @internal */
export type DocumentRequest =
  | { readonly method: 'info' }
  | { readonly method: 'page'; readonly page: PageNumber }
  | {
      readonly method: 'render';
      readonly page: PageNumber;
      readonly options: Omit<ImagesOptions, 'pages'>;
    }
  | { readonly method: 'text'; readonly page: PageNumber; readonly withPositions: boolean }
  | {
      readonly method: 'search';
      readonly query: string | RegExp;
      readonly pages: SelectionLike | undefined;
    }
  | {
      readonly method: 'findPersonalData';
      readonly detectors: readonly PersonalDataType[];
      readonly pages: SelectionLike | undefined;
    }
  | { readonly method: 'blankPages'; readonly pages: SelectionLike | undefined }
  | { readonly method: 'formFields' }
  | { readonly method: 'formValues' }
  | { readonly method: 'annotations'; readonly pages: SelectionLike | undefined }
  | { readonly method: 'annotationData'; readonly pages: SelectionLike | undefined }
  | { readonly method: 'attachments' }
  | { readonly method: 'attachment'; readonly name: string }
  | { readonly method: 'bookmarks' }
  | { readonly method: 'accessibility' }
  | { readonly method: 'layers' }
  | { readonly method: 'pageLabels' }
  | { readonly method: 'signatures' }
  | { readonly method: 'bitmap'; readonly page: PageNumber; readonly dpi: number }
  | { readonly method: 'png'; readonly image: PageBitmap };

/** The answer to each request. @internal */
export interface DocumentAnswers {
  info: DocumentInfo;
  page: PageInfo;
  render: RenderedPage;
  text: string | TextRun[];
  search: SearchHit[];
  findPersonalData: PersonalDataHit[];
  blankPages: PageNumber[];
  accessibility: AccessibilityReport;
  formFields: FormField[];
  formValues: FormValues;
  annotations: Annotation[];
  annotationData: AnnotationData[];
  attachments: { name: string; size: number }[];
  attachment: OutputFile;
  bookmarks: Bookmark[];
  layers: Layer[];
  pageLabels: string[];
  signatures: StoredSignature[];
  bitmap: PageBitmap;
  png: { readonly bytes: Uint8Array<ArrayBuffer> };
}

/** @internal */
export type DocumentAnswer = DocumentAnswers[keyof DocumentAnswers];

function renderOptions(value: unknown): Omit<ImagesOptions, 'pages'> {
  const result = z.safeParse(imagesOutputOptions, value);
  if (!result.success || result.data.pages !== undefined) {
    throw new PdfBastionError(
      'INVALID_ARGUMENT',
      result.success
        ? 'render() draws its own page: pass no pages.'
        : `Invalid options for render(): ${problemText(explain(result.error, value))}`,
    );
  }
  if (result.data.background === 'transparent' && result.data.format === 'jpeg') {
    throw new PdfBastionError(
      'INVALID_ARGUMENT',
      'JPEG has no transparency: use PNG or WebP for a transparent background.',
    );
  }
  return result.data;
}

/** PDFium may open a file whose list of pages pdf-lib cannot read: say so when a read fails on it. */
async function readable<T>(doc: PdfLibDocument, read: () => T | Promise<T>): Promise<T> {
  try {
    return await read();
  } catch (error) {
    if (!(error instanceof PdfBastionError)) {
      const { countPages } = await import('../engines/pdf-lib/adapter.ts');
      countPages(doc.pdf);
    }
    throw error;
  }
}

/** @internal */
export class DocumentSession {
  readonly #bytes: Uint8Array;
  readonly #password: string | undefined;
  readonly #pdfium: PdfiumDocument;
  #pdfLib: Promise<PdfLibDocument> | undefined;
  readonly pageCount: number;

  private constructor(bytes: Uint8Array, password: string | undefined, doc: PdfiumDocument) {
    this.#bytes = bytes;
    this.#password = password;
    this.#pdfium = doc;
    this.pageCount = pdfiumAdapter.pageCount(doc);
  }

  /** Open with PDFium; throws `LIMIT_EXCEEDED` above `limits.maxPages`. */
  static async open(bytes: Uint8Array, password: string | undefined): Promise<DocumentSession> {
    const doc = await pdfiumAdapter.open(bytes, password === undefined ? {} : { password });
    const session = new DocumentSession(bytes, password, doc);
    const max = getConfig().limits.maxPages;
    if (session.pageCount > max) {
      session.close();
      throw new PdfBastionError(
        'LIMIT_EXCEEDED',
        `Document has ${session.pageCount} pages, above limits.maxPages (${max}).`,
        { details: { limit: 'maxPages', pages: session.pageCount, max } },
      );
    }
    return session;
  }

  #lib(): Promise<PdfLibDocument> {
    this.#pdfLib ??= import('../engines/pdf-lib/adapter.ts').then(({ pdfLibAdapter }) =>
      pdfLibAdapter.open(
        this.#bytes,
        this.#password === undefined ? {} : { password: this.#password },
      ),
    );
    return this.#pdfLib;
  }

  #index(page: PageNumber): number {
    return pageIndex(page, this.pageCount);
  }

  /** Answer one request. `check` throws when the caller gave up (abort, timeout). */
  async call(request: DocumentRequest, check: () => void): Promise<DocumentAnswer> {
    switch (request.method) {
      case 'page':
        return pageInfo(this.#pdfium, this.#index(request.page));
      case 'render': {
        const options = renderOptions(request.options);
        const { renderImages } = await import('./render.ts');
        const [image] = await renderImages(
          pdfiumAdapter,
          this.#pdfium,
          { ...options, pages: [this.#index(request.page) + 1] },
          check,
        );
        if (!image) throw new PdfBastionError('INTERNAL', 'The page was not rendered.');
        return image;
      }
      case 'bitmap': {
        const [{ composite }, { MAX_PIXELS }] = await Promise.all([
          import('./render.ts'),
          import('../engines/image/limits.ts'),
        ]);
        const bitmap = pdfiumAdapter.renderPage(
          this.#pdfium,
          this.#index(request.page),
          request.dpi / 72,
          MAX_PIXELS,
        );
        composite(bitmap, '#ffffff');
        const { data, width, height } = bitmap;
        // `bytes` travels to the calling thread without a copy (see `answerBytes`).
        return { bytes: new Uint8Array(data.buffer as ArrayBuffer), width, height };
      }
      case 'png': {
        const { encodeImage } = await import('../engines/image/codecs.ts');
        const { bytes, width, height } = request.image;
        const data = new Uint8ClampedArray(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        return { bytes: await encodeImage({ data, width, height }, 'png', 100) };
      }
      case 'text': {
        const { extractText } = await import('./text.ts');
        return extractText(
          pdfiumAdapter,
          this.#pdfium,
          { pages: [this.#index(request.page) + 1], withPositions: request.withPositions },
          check,
        );
      }
      case 'search': {
        if (
          !(request.query instanceof RegExp) &&
          (typeof request.query !== 'string' || request.query.trim() === '')
        ) {
          throw new PdfBastionError('INVALID_ARGUMENT', 'Search for a non-empty text or a RegExp.');
        }
        const { searchPage } = await import('../engines/pdfium/text.ts');
        const hits: SearchHit[] = [];
        const indexes = [...new Set(resolvePages(request.pages ?? 'all', this.pageCount))].sort(
          (a, b) => a - b,
        );
        for (const index of indexes) {
          check();
          hits.push(...searchPage(this.#pdfium, index, index + 1, request.query));
        }
        return hits;
      }
      case 'findPersonalData': {
        const [{ findOnPage }, { findPii, PERSONAL_DATA_TYPES }] = await Promise.all([
          import('../engines/pdfium/text.ts'),
          import('./pii.ts'),
        ]);
        // From another thread: check what arrived.
        const given: readonly unknown[] = Array.isArray(request.detectors) ? request.detectors : [];
        const known = (value: unknown): value is PersonalDataType =>
          PERSONAL_DATA_TYPES.includes(value as PersonalDataType);
        const unknown = given.find((value) => !known(value));
        const detectors = given.filter(known);
        if (detectors.length === 0 || unknown !== undefined) {
          throw new PdfBastionError(
            'INVALID_ARGUMENT',
            `Give detectors among ${PERSONAL_DATA_TYPES.join(', ')}${unknown === undefined ? '' : ` (not ${JSON.stringify(unknown)})`}.`,
          );
        }
        const hits: PersonalDataHit[] = [];
        const indexes = [...new Set(resolvePages(request.pages ?? 'all', this.pageCount))].sort(
          (a, b) => a - b,
        );
        for (const index of indexes) {
          check();
          for (const { detector, text, areas } of findOnPage(this.#pdfium, index, (pageText) =>
            findPii(pageText, detectors),
          )) {
            hits.push({ page: index + 1, detector, text, areas });
          }
        }
        return hits;
      }
      case 'blankPages': {
        const { isBlankPage } = await import('../engines/pdfium/blank.ts');
        const indexes = [...new Set(resolvePages(request.pages ?? 'all', this.pageCount))].sort(
          (a, b) => a - b,
        );
        const blank: PageNumber[] = [];
        for (const index of indexes) {
          check();
          if (isBlankPage(this.#pdfium, index)) blank.push(index + 1);
        }
        return blank;
      }
      case 'accessibility': {
        const [{ documentIssues }, { isPicture }, doc] = await Promise.all([
          import('../engines/pdf-lib/accessibility.ts'),
          import('../engines/pdfium/scanned.ts'),
          this.#lib(),
        ]);
        const { issues, checked, described } = await readable(doc, () => documentIssues(doc.pdf));
        for (let index = 0; index < this.pageCount; index += 1) {
          check();
          if (described.has(index + 1) || !isPicture(this.#pdfium, index)) continue;
          const message = 'The page is a picture without text.';
          issues.push({ rule: 'page-text', message, page: index + 1 });
        }
        return { issues, checked: [...checked, 'page-text'] };
      }
      case 'info': {
        const [{ pdfLibAdapter }, doc] = await Promise.all([
          import('../engines/pdf-lib/adapter.ts'),
          this.#lib(),
        ]);
        return readable(doc, () => pdfLibAdapter.info(doc, this.#bytes));
      }
      case 'annotationData': {
        const [{ annotationData }, doc] = await Promise.all([
          import('../engines/pdf-lib/annotation-data.ts'),
          this.#lib(),
        ]);
        const indexes = new Set(resolvePages(request.pages ?? 'all', this.pageCount));
        const sorted = [...indexes].sort((a, b) => a - b);
        return readable(doc, () => annotationData(doc.pdf, sorted));
      }
      default:
        return this.#lib().then((doc) => readable(doc, () => this.#read(request, doc)));
    }
  }

  async #read(
    request: Extract<
      DocumentRequest,
      {
        method:
          | 'formFields'
          | 'formValues'
          | 'annotations'
          | 'attachments'
          | 'attachment'
          | 'bookmarks'
          | 'layers'
          | 'pageLabels'
          | 'signatures';
      }
    >,
    doc: PdfLibDocument,
  ): Promise<DocumentAnswer> {
    const reads = await import('../engines/pdf-lib/reads.ts');
    switch (request.method) {
      case 'formFields':
        return reads.formFields(doc.pdf);
      case 'formValues':
        return reads.formValues(doc.pdf);
      case 'annotations': {
        const indexes = new Set(resolvePages(request.pages ?? 'all', this.pageCount));
        return reads.listAnnotations(
          doc.pdf,
          [...indexes].sort((a, b) => a - b),
        );
      }
      case 'attachments':
        return reads.listAttachments(doc.pdf);
      case 'attachment':
        return reads.getAttachment(doc.pdf, request.name);
      case 'bookmarks':
        return reads.bookmarkTree(doc.pdf);
      case 'layers':
        return reads.listLayers(doc.pdf);
      case 'pageLabels':
        return reads.pageLabelTexts(doc.pdf);
      case 'signatures':
        return reads.storedSignatures(doc.pdf);
    }
  }

  /** Free PDFium's memory. pdf-lib's is garbage collected. Idempotent. */
  close(): void {
    void pdfiumAdapter.close(this.#pdfium);
  }
}
