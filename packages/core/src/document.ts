/**
 * `openDocument()` (spec §5.3): read a PDF without building a pipeline. The document lives in a
 * worker of its own until `close()`; engines load there on first need.
 */
import type {
  Annotation,
  Bookmark,
  FormField,
  Layer,
  PdfDocument,
  PdfPage,
  PersonalDataHit,
  SearchHit,
} from './api/document.ts';
import type { OpenOptions, PdfInput } from './api/inputs.ts';
import type { FormValues, PiiDetector } from './api/operations.ts';
import type { PageNumber, PageSelection } from './api/pages.ts';
import type { RunOptions, ToImagesOptions } from './api/pipeline.ts';
import type { DocumentInfo, OutputFile, PageInfo, RenderedPage, TextRun } from './api/results.ts';
import { getConfig } from './config.ts';
import { PdfBastionError } from './errors.ts';
import type { DocumentBackend } from './runtime/open-document.ts';
import type { DocumentAnswers, DocumentRequest } from './runtime/document-session.ts';
import { readInput } from './runtime/read-input.ts';

type Method = keyof DocumentAnswers;

function ask<M extends Method>(
  backend: DocumentBackend,
  request: Extract<DocumentRequest, { method: M }>,
  signal?: AbortSignal,
): Promise<DocumentAnswers[M]> {
  return backend.call(request, signal) as Promise<DocumentAnswers[M]>;
}

class Page implements PdfPage {
  readonly #backend: DocumentBackend;
  readonly number: PageNumber;
  readonly width: number;
  readonly height: number;
  readonly rotation: PageInfo['rotation'];

  constructor(backend: DocumentBackend, info: PageInfo) {
    this.#backend = backend;
    this.number = info.number;
    this.width = info.width;
    this.height = info.height;
    this.rotation = info.rotation;
  }

  render(options: Omit<ToImagesOptions, 'pages'> = {}): Promise<RenderedPage> {
    const { format, dpi, quality, background } = options;
    return ask(
      this.#backend,
      { method: 'render', page: this.number, options: { format, dpi, quality, background } },
      options.signal,
    );
  }

  text(options?: { readonly withPositions?: false } & RunOptions): Promise<string>;
  text(options: { readonly withPositions: true } & RunOptions): Promise<TextRun[]>;
  async text(
    options: { readonly withPositions?: boolean } & RunOptions = {},
  ): Promise<string | TextRun[]> {
    return ask(
      this.#backend,
      { method: 'text', page: this.number, withPositions: options.withPositions === true },
      options.signal,
    );
  }
}

class Document implements PdfDocument {
  readonly #backend: DocumentBackend;
  #closed = false;
  readonly pageCount: number;

  readonly form = {
    fields: (): Promise<FormField[]> => this.#ask({ method: 'formFields' }),
    values: (): Promise<FormValues> => this.#ask({ method: 'formValues' }),
  };

  readonly annotations = {
    list: (page?: PageNumber): Promise<Annotation[]> => this.#ask({ method: 'annotations', page }),
  };

  readonly attachments = {
    list: (): Promise<{ readonly name: string; readonly size: number }[]> =>
      this.#ask({ method: 'attachments' }),
    get: (name: string): Promise<OutputFile> => this.#ask({ method: 'attachment', name }),
  };

  constructor(backend: DocumentBackend) {
    this.#backend = backend;
    this.pageCount = backend.pageCount;
  }

  #ask<M extends Method>(
    request: Extract<DocumentRequest, { method: M }>,
    signal?: AbortSignal,
  ): Promise<DocumentAnswers[M]> {
    if (this.#closed) {
      return Promise.reject(new PdfBastionError('INVALID_ARGUMENT', 'The document is closed.'));
    }
    return ask(this.#backend, request, signal);
  }

  info(): Promise<DocumentInfo> {
    return this.#ask({ method: 'info' });
  }

  async getPage(page: PageNumber): Promise<PdfPage> {
    return new Page(this.#backend, await this.#ask({ method: 'page', page }));
  }

  search(
    query: string | RegExp,
    options: { readonly pages?: PageSelection } & RunOptions = {},
  ): Promise<SearchHit[]> {
    return this.#ask({ method: 'search', query, pages: options.pages }, options.signal);
  }

  findPersonalData(
    detectors: readonly PiiDetector[],
    options: { readonly pages?: PageSelection } & RunOptions = {},
  ): Promise<PersonalDataHit[]> {
    return this.#ask(
      { method: 'findPersonalData', detectors: [...detectors], pages: options.pages },
      options.signal,
    );
  }

  bookmarks(): Promise<Bookmark[]> {
    return this.#ask({ method: 'bookmarks' });
  }

  layers(): Promise<Layer[]> {
    return this.#ask({ method: 'layers' });
  }

  pageLabels(): Promise<string[]> {
    return this.#ask({ method: 'pageLabels' });
  }

  close(): Promise<void> {
    if (!this.#closed) {
      this.#closed = true;
      this.#backend.close();
    }
    return Promise.resolve();
  }

  [Symbol.asyncDispose](): Promise<void> {
    return this.close();
  }
}

/**
 * Open a PDF to read it: pages, text, search, form, annotations, attachments, bookmarks,
 * layers, page labels. Close it when done (`await using doc = await openDocument(file)`, or `close()`): it
 * holds a worker and engine memory until then.
 *
 * @public
 */
export async function openDocument(
  input: PdfInput,
  options: OpenOptions = {},
): Promise<PdfDocument> {
  const { bytes } = await readInput(input, getConfig().limits.maxInputBytes);
  const { openBackend } = await import('./runtime/open-document.ts');
  return new Document(await openBackend(bytes, options.password));
}
