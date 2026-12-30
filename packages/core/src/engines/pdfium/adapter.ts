/**
 * The PDFium engine (ADR 0002): rendering, text (`text.ts`) and repair (open and save); redaction
 * in a later step.
 * One PDFium instance per thread, created on first use from the lazily loaded WASM.
 */
import { init, type WrappedPdfiumModule } from '@embedpdf/pdfium';

import type { EngineAdapter, EngineOpenOptions, EngineSaveOptions } from '../../api/plugin.ts';
import type { PageInfo } from '../../api/results.ts';
import { PdfBastionError } from '../../errors.ts';
import { wasmBytes } from '../wasm.ts';

/** @internal */
export interface PdfiumDocument {
  readonly handle: number;
  /** Input bytes in WASM memory: PDFium reads them lazily, they live as long as the document. */
  readonly pointer: number;
  readonly encrypted: boolean;
  /** Form-fill environment: PDFium draws form fields only through it (`FPDF_FFLDraw`). */
  readonly formInfo: number;
  readonly form: number;
  closed: boolean;
}

/** Non-premultiplied RGBA pixels of a rendered page. @internal */
export interface RenderedBitmap {
  readonly data: Uint8ClampedArray;
  readonly width: number;
  readonly height: number;
}

/** @internal */
export interface RenderCapableAdapter<D> extends EngineAdapter<D> {
  /**
   * Render one page as displayed (crop box and `/Rotate` applied), annotations included, on a
   * transparent background.
   *
   * @param index 0-based page index.
   * @param scale Pixels per PDF point (`dpi / 72`).
   * @param maxPixels Throw `LIMIT_EXCEEDED` above this many pixels.
   */
  renderPage(doc: D, index: number, scale: number, maxPixels: number): RenderedBitmap;
}

// fpdfview.h
const FPDF_ERR_PASSWORD = 4;
const FPDF_ERR_SECURITY = 5;
const FPDF_ANNOT = 0x01;
const FPDF_REVERSE_BYTE_ORDER = 0x10;
/** PDFium's own bitmap size limit per side. */
const MAX_SIDE = 32_767;

let instance: Promise<WrappedPdfiumModule> | undefined;
/** The loaded instance, for the synchronous page-level calls made on an open document. */
let ready: WrappedPdfiumModule | undefined;

async function loadPdfium(): Promise<WrappedPdfiumModule> {
  const bytes = await wasmBytes('pdfium.wasm', '@embedpdf/pdfium/pdfium.wasm');
  try {
    const module = await init(bytes === undefined ? {} : { wasmBinary: bytes.buffer });
    module.PDFiumExt_Init();
    ready = module;
    return module;
  } catch (cause) {
    throw new PdfBastionError('ENGINE_LOAD_FAILED', 'Cannot start the PDFium engine.', {
      details: { engine: 'pdfium' },
      cause,
    });
  }
}

/** The PDFium instance of this thread. @internal */
export function pdfium(): Promise<WrappedPdfiumModule> {
  instance ??= loadPdfium().catch((error: unknown) => {
    instance = undefined;
    throw error;
  });
  return instance;
}

function openWith(
  m: WrappedPdfiumModule,
  bytes: Uint8Array,
  password: string,
): { handle: number; pointer: number; error: number } {
  const pointer = m.pdfium.wasmExports.malloc(Math.max(1, bytes.length));
  if (!pointer) {
    throw new PdfBastionError('LIMIT_EXCEEDED', 'Not enough memory to open the document.', {
      details: { limit: 'memory', bytes: bytes.length },
    });
  }
  m.pdfium.HEAPU8.set(bytes, pointer);
  const handle = m.FPDF_LoadMemDocument(pointer, bytes.length, password);
  if (handle) return { handle, pointer, error: 0 };
  const error = m.FPDF_GetLastError();
  m.pdfium.wasmExports.free(pointer);
  return { handle: 0, pointer: 0, error };
}

async function open(bytes: Uint8Array, options: EngineOpenOptions): Promise<PdfiumDocument> {
  if (options.incremental === true) {
    throw new PdfBastionError(
      'UNSUPPORTED_FEATURE',
      'The PDFium engine cannot save incremental updates.',
      { details: { engine: 'pdfium' } },
    );
  }
  const m = await pdfium();
  const opened = openWith(m, bytes, options.password ?? '');
  if (!opened.handle) {
    if (opened.error === FPDF_ERR_PASSWORD) {
      throw options.password === undefined
        ? new PdfBastionError('PASSWORD_REQUIRED', 'The document is encrypted: pass its password.')
        : new PdfBastionError('WRONG_PASSWORD', 'The password is not correct for this document.');
    }
    if (opened.error === FPDF_ERR_SECURITY) {
      throw new PdfBastionError(
        'ENCRYPTION_UNSUPPORTED',
        'This encryption method is not supported.',
      );
    }
    throw new PdfBastionError('CORRUPT_FILE', 'The file is not a readable PDF.', {
      details: { pdfiumError: opened.error },
    });
  }
  // No JavaScript runs: this PDFium build has no JS engine and page actions are never triggered.
  const formInfo = m.PDFiumExt_OpenFormFillInfo();
  const form = m.PDFiumExt_InitFormFillEnvironment(opened.handle, formInfo);
  if (form) m.FPDF_RemoveFormFieldHighlight(form);
  return {
    handle: opened.handle,
    pointer: opened.pointer,
    encrypted: m.FPDF_GetSecurityHandlerRevision(opened.handle) !== -1,
    formInfo,
    form,
    closed: false,
  };
}

/** The document handle; throws when it was closed. @internal */
export function live(doc: PdfiumDocument): number {
  if (doc.closed) throw new PdfBastionError('INTERNAL', 'The PDFium document is closed.');
  return doc.handle;
}

async function save(doc: PdfiumDocument, options: EngineSaveOptions): Promise<Uint8Array> {
  if (options.incremental) {
    throw new PdfBastionError(
      'UNSUPPORTED_FEATURE',
      'The PDFium engine cannot save incremental updates.',
      { details: { engine: 'pdfium' } },
    );
  }
  const m = await pdfium();
  // Like pdf-lib, PDFium saves decrypted: the document was opened with its password, and the
  // executor only gives back a PDF from an encrypted input after unlock(), or through protect() on
  // pdf-lib. Otherwise these bytes only go to the next engine, to be read.
  if (doc.encrypted && !m.EPDF_RemoveEncryption(live(doc))) {
    throw new PdfBastionError('INTERNAL', 'PDFium could not remove the encryption.');
  }
  const writer = m.PDFiumExt_OpenFileWriter();
  try {
    if (!m.PDFiumExt_SaveAsCopy(live(doc), writer)) {
      throw new PdfBastionError('INTERNAL', 'PDFium could not save the document.');
    }
    const size = m.PDFiumExt_GetFileWriterSize(writer);
    const out = m.pdfium.wasmExports.malloc(Math.max(1, size));
    try {
      m.PDFiumExt_GetFileWriterData(writer, out, size);
      return m.pdfium.HEAPU8.slice(out, out + size);
    } finally {
      m.pdfium.wasmExports.free(out);
    }
  } finally {
    m.PDFiumExt_CloseFileWriter(writer);
  }
}

/** The PDFium instance, once loaded (any open document implies it). @internal */
export function loaded(): WrappedPdfiumModule {
  if (!ready) throw new PdfBastionError('INTERNAL', 'PDFium is not loaded.');
  return ready;
}

/** See `RenderCapableAdapter`. @internal */
export function renderPage(
  doc: PdfiumDocument,
  index: number,
  scale: number,
  maxPixels: number,
): RenderedBitmap {
  const m = loaded();
  const page = m.FPDF_LoadPage(live(doc), index);
  if (!page) {
    throw new PdfBastionError('CORRUPT_FILE', `Page ${index + 1} cannot be read.`, {
      details: { page: index + 1 },
    });
  }
  if (doc.form) m.FORM_OnAfterLoadPage(page, doc.form);
  try {
    const width = Math.max(1, Math.round(m.FPDF_GetPageWidthF(page) * scale));
    const height = Math.max(1, Math.round(m.FPDF_GetPageHeightF(page) * scale));
    if (width > MAX_SIDE || height > MAX_SIDE || width * height > maxPixels) {
      throw new PdfBastionError(
        'LIMIT_EXCEEDED',
        `Page ${index + 1} would render to ${width}×${height} pixels: lower the dpi.`,
        { details: { limit: 'pixels', page: index + 1, width, height, max: maxPixels } },
      );
    }
    const bitmap = m.FPDFBitmap_Create(width, height, 1);
    if (!bitmap) {
      throw new PdfBastionError('LIMIT_EXCEEDED', 'Not enough memory to render the page.', {
        details: { limit: 'memory', page: index + 1, width, height },
      });
    }
    try {
      m.FPDFBitmap_FillRect(bitmap, 0, 0, width, height, 0x00000000);
      m.FPDF_RenderPageBitmap(
        bitmap,
        page,
        0,
        0,
        width,
        height,
        0,
        FPDF_ANNOT | FPDF_REVERSE_BYTE_ORDER,
      );
      if (doc.form) {
        m.FPDF_FFLDraw(
          doc.form,
          bitmap,
          page,
          0,
          0,
          width,
          height,
          0,
          FPDF_ANNOT | FPDF_REVERSE_BYTE_ORDER,
        );
      }
      const stride = m.FPDFBitmap_GetStride(bitmap);
      const buffer = m.FPDFBitmap_GetBuffer(bitmap);
      const data = new Uint8ClampedArray(width * height * 4);
      const heap = m.pdfium.HEAPU8;
      const row = width * 4;
      for (let y = 0; y < height; y += 1) {
        data.set(heap.subarray(buffer + y * stride, buffer + y * stride + row), y * row);
      }
      return { data, width, height };
    } finally {
      m.FPDFBitmap_Destroy(bitmap);
    }
  } finally {
    if (doc.form) m.FORM_OnBeforeClosePage(page, doc.form);
    m.FPDF_ClosePage(page);
  }
}

/** Comments, links and form fields of a page. 0-based `index`. @internal */
export function annotationCount(doc: PdfiumDocument, index: number): number {
  const m = loaded();
  const page = m.FPDF_LoadPage(live(doc), index);
  if (!page) return 0;
  try {
    return m.FPDFPage_GetAnnotCount(page);
  } finally {
    m.FPDF_ClosePage(page);
  }
}

/** Displayed size (rotation applied) and rotation of a page. 0-based `index`. @internal */
export function pageInfo(doc: PdfiumDocument, index: number): PageInfo {
  const m = loaded();
  const page = m.FPDF_LoadPage(live(doc), index);
  if (!page) {
    throw new PdfBastionError('CORRUPT_FILE', `Page ${index + 1} cannot be read.`, {
      details: { page: index + 1 },
    });
  }
  try {
    const round = (value: number): number => Math.round(value * 100) / 100;
    return {
      number: index + 1,
      width: round(m.FPDF_GetPageWidthF(page)),
      height: round(m.FPDF_GetPageHeightF(page)),
      rotation: ((((m.FPDFPage_GetRotation(page) % 4) + 4) % 4) * 90) as PageInfo['rotation'],
    };
  } finally {
    m.FPDF_ClosePage(page);
  }
}

/** @internal */
export const pdfiumAdapter: RenderCapableAdapter<PdfiumDocument> = {
  id: 'pdfium',
  open,
  save,
  pageCount: (doc) => loaded().FPDF_GetPageCount(live(doc)),
  wasEncrypted: (doc) => doc.encrypted,
  close: (doc) => {
    if (doc.closed || !ready) return;
    doc.closed = true;
    if (doc.form) ready.PDFiumExt_ExitFormFillEnvironment(doc.form);
    if (doc.formInfo) ready.PDFiumExt_CloseFormFillInfo(doc.formInfo);
    ready.FPDF_CloseDocument(doc.handle);
    ready.pdfium.wasmExports.free(doc.pointer);
  },
  renderPage,
};
