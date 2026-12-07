/**
 * Thin helpers over @embedpdf/pdfium's raw PDFium bindings, enough to prove capabilities.
 * Runtime-agnostic: the caller provides the WASM bytes (Node: file, browser: asset URL).
 */
import { init, type WrappedPdfiumModule } from '@embedpdf/pdfium';

export type Pdfium = WrappedPdfiumModule;

export async function loadPdfium(wasmBinary: ArrayBuffer): Promise<Pdfium> {
  const m = await init({ wasmBinary });
  m.PDFiumExt_Init();
  return m;
}

export function openDoc(
  m: Pdfium,
  bytes: Uint8Array,
  password = '',
): { doc: number; error: number; free: () => void } {
  const ptr = m.pdfium.wasmExports.malloc(bytes.length);
  m.pdfium.HEAPU8.set(bytes, ptr);
  const doc = m.FPDF_LoadMemDocument(ptr, bytes.length, password);
  const error = doc ? 0 : m.FPDF_GetLastError();
  // The memory must outlive the document (PDFium reads it lazily).
  const free = (): void => {
    if (doc) m.FPDF_CloseDocument(doc);
    m.pdfium.wasmExports.free(ptr);
  };
  return { doc, error, free };
}

export function saveDoc(m: Pdfium, doc: number): Uint8Array {
  const writer = m.PDFiumExt_OpenFileWriter();
  try {
    if (!m.PDFiumExt_SaveAsCopy(doc, writer)) throw new Error('PDFiumExt_SaveAsCopy failed');
    const size = m.PDFiumExt_GetFileWriterSize(writer);
    const out = m.pdfium.wasmExports.malloc(size);
    m.PDFiumExt_GetFileWriterData(writer, out, size);
    const bytes = m.pdfium.HEAPU8.slice(out, out + size);
    m.pdfium.wasmExports.free(out);
    return bytes;
  } finally {
    m.PDFiumExt_CloseFileWriter(writer);
  }
}

export function withPage<T>(m: Pdfium, doc: number, index: number, fn: (page: number) => T): T {
  const page = m.FPDF_LoadPage(doc, index);
  if (!page) throw new Error(`FPDF_LoadPage(${index}) failed`);
  try {
    return fn(page);
  } finally {
    m.FPDF_ClosePage(page);
  }
}

export function pageText(m: Pdfium, doc: number, index: number): string {
  return withPage(m, doc, index, (page) => {
    const text = m.FPDFText_LoadPage(page);
    try {
      const count = m.FPDFText_CountChars(text);
      const buf = m.pdfium.wasmExports.malloc((count + 1) * 2);
      m.FPDFText_GetText(text, 0, count, buf);
      const result = m.pdfium.UTF16ToString(buf);
      m.pdfium.wasmExports.free(buf);
      return result;
    } finally {
      m.FPDFText_ClosePage(text);
    }
  });
}

/** Renders a page to BGRA pixels. */
export function renderPage(
  m: Pdfium,
  doc: number,
  index: number,
  scale = 1,
): { width: number; height: number; stride: number; pixels: Uint8Array } {
  return withPage(m, doc, index, (page) => {
    const width = Math.round(m.FPDF_GetPageWidthF(page) * scale);
    const height = Math.round(m.FPDF_GetPageHeightF(page) * scale);
    const bitmap = m.FPDFBitmap_Create(width, height, 1);
    try {
      m.FPDFBitmap_FillRect(bitmap, 0, 0, width, height, 0xffffffff);
      m.FPDF_RenderPageBitmap(bitmap, page, 0, 0, width, height, 0, 0x10 /* FPDF_ANNOT */);
      const stride = m.FPDFBitmap_GetStride(bitmap);
      const buffer = m.FPDFBitmap_GetBuffer(bitmap);
      const pixels = m.pdfium.HEAPU8.slice(buffer, buffer + stride * height);
      return { width, height, stride, pixels };
    } finally {
      m.FPDFBitmap_Destroy(bitmap);
    }
  });
}

/** Counts non-white pixels inside a rectangle of a rendered page (BGRA). */
export function inkInside(
  r: { width: number; stride: number; pixels: Uint8Array },
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): number {
  let ink = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = y * r.stride + x * 4;
      if ((r.pixels[i] ?? 255) < 200) ink++;
    }
  }
  return ink;
}

export function metaText(m: Pdfium, doc: number, tag: string): string {
  const size = m.FPDF_GetMetaText(doc, tag, 0, 0);
  const buf = m.pdfium.wasmExports.malloc(size);
  m.FPDF_GetMetaText(doc, tag, buf, size);
  const value = m.pdfium.UTF16ToString(buf);
  m.pdfium.wasmExports.free(buf);
  return value;
}

/** True redaction of the text inside a rectangle given in PDF user space. */
export function redactRect(
  m: Pdfium,
  doc: number,
  index: number,
  rect: { left: number; top: number; right: number; bottom: number },
): boolean {
  return withPage(m, doc, index, (page) => {
    const ptr = m.pdfium.wasmExports.malloc(16);
    [rect.left, rect.top, rect.right, rect.bottom].forEach((v, i) =>
      m.pdfium.setValue(ptr + i * 4, v, 'float'),
    );
    try {
      const ok = m.EPDFText_RedactInRect(page, ptr, true, false);
      return ok && m.FPDFPage_GenerateContent(page);
    } finally {
      m.pdfium.wasmExports.free(ptr);
    }
  });
}

/** Number of matches of `query` on a page. */
export function countMatches(m: Pdfium, doc: number, index: number, query: string): number {
  return withPage(m, doc, index, (page) => {
    const text = m.FPDFText_LoadPage(page);
    const bytes = (query.length + 1) * 2;
    const q = m.pdfium.wasmExports.malloc(bytes);
    m.pdfium.stringToUTF16(query, q, bytes);
    const search = m.FPDFText_FindStart(text, q, 0, 0);
    let count = 0;
    while (m.FPDFText_FindNext(search)) count++;
    m.FPDFText_FindClose(search);
    m.pdfium.wasmExports.free(q);
    m.FPDFText_ClosePage(text);
    return count;
  });
}
