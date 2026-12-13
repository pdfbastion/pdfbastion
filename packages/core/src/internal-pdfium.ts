/**
 * `@pdfbastion/core/internal/pdfium`: the PDFium engine's document handle and redaction, for the
 * official plugins' implementations (loaded lazily by them). Not a public API: it changes without
 * notice; official packages are released together, at the same version.
 *
 * @packageDocumentation
 * @internal
 */
export { pageInfo, pdfiumAdapter } from './engines/pdfium/adapter.ts';
export type { PdfiumDocument, RenderedBitmap } from './engines/pdfium/adapter.ts';
export { scanDpi } from './engines/pdfium/images.ts';
export { pageRuns, pageText } from './engines/pdfium/text.ts';
export { composite } from './runtime/render.ts';
export { redactPages } from './engines/pdfium/redact.ts';
export type { PageRedaction, RedactPlan, RedactReport } from './engines/pdfium/redact.ts';
