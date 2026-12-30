/** Pages that are only a picture, such as those of a scan, for `checkAccessibility()`. */
import type { WrappedPdfiumModule } from '@embedpdf/pdfium';

import type { PdfiumDocument } from './adapter.ts';
import { hasImage } from './images.ts';
import { pageText, withTextPage } from './text.ts';

/** A smaller picture, such as a logo on a cover, is not the page. */
const MOST = 0.5;

/** Whether a page (0-based) has no text, and pictures over most of it. @internal */
export function isPicture(doc: PdfiumDocument, index: number): boolean {
  if (pageText(doc, index).trim() !== '') return false;
  return withTextPage(doc, index, (m, page) => {
    const whole = m.FPDF_GetPageWidthF(page) * m.FPDF_GetPageHeightF(page);
    let covered = 0;
    // A scan may be cut into strips.
    for (let i = 0; i < m.FPDFPage_CountObjects(page); i += 1) {
      const object = m.FPDFPage_GetObject(page, i);
      if (object && hasImage(m, object)) covered += area(m, object);
    }
    return covered >= MOST * whole;
  });
}

function area(m: WrappedPdfiumModule, object: number): number {
  const at = m.pdfium.wasmExports.malloc(16);
  try {
    if (!m.FPDFPageObj_GetBounds(object, at, at + 4, at + 8, at + 12)) return 0;
    const [left = 0, bottom = 0, right = 0, top = 0] = new Float32Array(
      m.pdfium.HEAPU8.slice(at, at + 16).buffer,
    );
    return Math.abs((right - left) * (top - bottom));
  } finally {
    m.pdfium.wasmExports.free(at);
  }
}
