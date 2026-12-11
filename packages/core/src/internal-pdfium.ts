/**
 * `@pdfbastion/core/internal/pdfium`: the PDFium engine's document handle and redaction, for the
 * official plugins' implementations (loaded lazily by them). Not a public API: it changes without
 * notice; official packages are released together, at the same version.
 *
 * @packageDocumentation
 * @internal
 */
export type { PdfiumDocument } from './engines/pdfium/adapter.ts';
export { redactPages } from './engines/pdfium/redact.ts';
export type { PageRedaction, RedactPlan, RedactReport } from './engines/pdfium/redact.ts';
