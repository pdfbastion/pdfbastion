/**
 * Same engines in a real browser (Chromium via Playwright): WASM loaded from a self-hosted
 * asset URL, as the library will do with `configure({ wasm: { baseUrl } })`.
 */
import pdfiumWasmUrl from '@embedpdf/pdfium/pdfium.wasm?url';
import qpdfWasmUrl from '@neslinesli93/qpdf-wasm/dist/qpdf.wasm?url';
import { beforeAll, describe, expect, it } from 'vitest';

import { EMAIL, KEEP, latin1, SECRET, textPdf } from '../fixtures.ts';
import {
  inkInside,
  loadPdfium,
  openDoc,
  pageText,
  type Pdfium,
  redactRect,
  renderPage,
  saveDoc,
} from '../pdfium.ts';
import { loadQpdf, type Qpdf } from '../qpdf.ts';

let m: Pdfium;
let qpdf: Qpdf;
let text: Uint8Array;

beforeAll(async () => {
  expect(typeof window).toBe('object'); // really running in a browser
  // Test code fetches the same-origin asset; the library will take the URL or bytes from the user.
  const wasm = await (await fetch(pdfiumWasmUrl)).arrayBuffer();
  [m, qpdf, text] = await Promise.all([loadPdfium(wasm), loadQpdf(() => qpdfWasmUrl), textPdf()]);
});

describe('engines in the browser (Chromium)', () => {
  it('PDFium renders, extracts text and truly redacts', () => {
    const { doc, free } = openDoc(m, text);
    expect(m.FPDF_GetPageCount(doc)).toBe(3);
    expect(pageText(m, doc, 0)).toContain(EMAIL);
    expect(inkInside(renderPage(m, doc, 0), 72, 177, 180, 197)).toBeGreaterThan(50);

    expect(redactRect(m, doc, 0, { left: 70, top: 665, right: 200, bottom: 645 })).toBe(true);
    const redacted = saveDoc(m, doc);
    free();

    const again = openDoc(m, redacted);
    const content = pageText(m, again.doc, 0);
    expect(content).not.toContain(SECRET);
    expect(content).toContain(KEEP);
    again.free();
  });

  it('qpdf encrypts with AES-256 and PDFium opens the result with the password', () => {
    const out = qpdf.run(
      [
        '/in.pdf',
        '--encrypt',
        '--user-password=u',
        '--owner-password=o',
        '--bits=256',
        '--',
        '/e.pdf',
      ],
      { '/in.pdf': text },
    );
    expect(out.code, out.stderr).toBe(0);
    const encrypted = out.read('/e.pdf');
    expect(latin1(encrypted)).toMatch(/\/R 6/);
    const { doc, error, free } = openDoc(m, encrypted, 'u');
    expect(error).toBe(0);
    expect(pageText(m, doc, 0)).toContain(SECRET);
    free();
  });
});
