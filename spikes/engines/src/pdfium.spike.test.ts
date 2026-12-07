import { PDFDocument } from '@cantoo/pdf-lib';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import {
  damagedFiles,
  EMAIL,
  formPdf,
  KEEP,
  latin1,
  pdfHex,
  SECRET,
  shiftXrefOffsets,
  textPdf,
} from './fixtures.ts';
import { pdfiumWasmNode, qpdfWasmPathNode } from './node-assets.ts';
import {
  countMatches,
  inkInside,
  loadPdfium,
  metaText,
  openDoc,
  pageText,
  type Pdfium,
  redactRect,
  renderPage,
  saveDoc,
  withPage,
} from './pdfium.ts';
import { loadQpdf, type Qpdf } from './qpdf.ts';

const FPDF_ERR_PASSWORD = 4;

let m: Pdfium;
let qpdf: Qpdf;
let text: Uint8Array;
const opened: (() => void)[] = [];

function open(bytes: Uint8Array, password?: string): number {
  const { doc, error, free } = openDoc(m, bytes, password);
  if (!doc) throw new Error(`FPDF_LoadMemDocument failed with error ${error}`);
  opened.push(free);
  return doc;
}

/** Uncompressed, object-stream-free copy, so content streams can be searched as text. */
function qdf(bytes: Uint8Array): string {
  const out = qpdf.run(['--qdf', '--object-streams=disable', '/in.pdf', '/qdf.pdf'], {
    '/in.pdf': bytes,
  });
  if (out.code !== 0 && out.code !== 3) throw new Error(out.stderr);
  return latin1(out.read('/qdf.pdf'));
}

beforeAll(async () => {
  const wasm = await pdfiumWasmNode();
  // The engine must load from the bytes we give it, without any network access.
  const fetchSpy = vi.fn(() => {
    throw new Error('network access attempted');
  });
  vi.stubGlobal('fetch', fetchSpy);
  m = await loadPdfium(wasm);
  vi.unstubAllGlobals();
  expect(fetchSpy).not.toHaveBeenCalled();
  [qpdf, text] = await Promise.all([loadQpdf(qpdfWasmPathNode), textPdf()]);
});

afterAll(() => opened.forEach((free) => free()));

describe('PDFium via @embedpdf/pdfium (Node)', () => {
  it('opens, reads metadata, saves and reopens', () => {
    const doc = open(text);
    expect(m.FPDF_GetPageCount(doc)).toBe(3);
    expect(metaText(m, doc, 'Title')).toBe('Spike fixture');
    const again = open(saveDoc(m, doc));
    expect(m.FPDF_GetPageCount(again)).toBe(3);
  });

  it('opens encrypted files with the right password only (AES-256, AES-128, RC4)', () => {
    for (const [global, flags] of [
      [[], ['--bits=256']],
      [[], ['--bits=128', '--use-aes=y']],
      [['--allow-weak-crypto'], ['--bits=128', '--use-aes=n']],
    ] as const) {
      const enc = qpdf
        .run(
          [
            ...global,
            '/in.pdf',
            '--encrypt',
            '--user-password=u',
            '--owner-password=o',
            ...flags,
            '--',
            '/e.pdf',
          ],
          { '/in.pdf': text },
        )
        .read('/e.pdf');
      expect(openDoc(m, enc).error).toBe(FPDF_ERR_PASSWORD);
      expect(openDoc(m, enc, 'wrong').error).toBe(FPDF_ERR_PASSWORD);
      const doc = open(enc, 'u');
      expect(pageText(m, doc, 0)).toContain(SECRET);
    }
  });

  it('renders a page to a bitmap', () => {
    const page = renderPage(m, open(text), 0, 1);
    expect([page.width, page.height]).toEqual([595, 842]);
    // SECRET is drawn at baseline y=650 (PDF space) → device rows ≈ 842-665 … 842-645
    expect(inkInside(page, 72, 177, 180, 197)).toBeGreaterThan(50);
    expect(inkInside(page, 300, 300, 500, 500)).toBe(0);
  });

  it('extracts text with character positions and searches it', () => {
    const doc = open(text);
    const content = pageText(m, doc, 0);
    expect(content).toContain(EMAIL);
    expect(content).toContain(KEEP);
    expect(countMatches(m, doc, 0, EMAIL)).toBe(1);
    expect(countMatches(m, doc, 1, EMAIL)).toBe(0);

    const box = withPage(m, doc, 0, (page) => {
      const tp = m.FPDFText_LoadPage(page);
      const index = content.indexOf(SECRET);
      const ptr = m.pdfium.wasmExports.malloc(32);
      m.FPDFText_GetCharBox(tp, index, ptr, ptr + 8, ptr + 16, ptr + 24);
      const [left, right, bottom, top] = [0, 8, 16, 24].map((o) =>
        m.pdfium.getValue(ptr + o, 'double'),
      ) as [number, number, number, number];
      m.pdfium.wasmExports.free(ptr);
      m.FPDFText_ClosePage(tp);
      return { left, right, bottom, top };
    });
    expect(box.left).toBeGreaterThan(71); // glyph box, slightly right of the text origin
    expect(box.left).toBeLessThan(74);
    expect(box.bottom).toBeGreaterThan(645);
    expect(box.top).toBeLessThan(665);
  });

  it('performs TRUE redaction: the text is removed from the content stream', () => {
    const before = qdf(text);
    expect(before).toContain(`(${SECRET}) Tj`); // control: findable before

    const doc = open(text);
    expect(redactRect(m, doc, 0, { left: 70, top: 665, right: 200, bottom: 645 })).toBe(true);
    const redacted = saveDoc(m, doc);

    const reopened = open(redacted);
    const content = pageText(m, reopened, 0);
    expect(content).not.toContain(SECRET);
    expect(content).toContain(KEEP);
    expect(content).toContain(EMAIL);

    const raw = qdf(redacted);
    expect(raw).not.toContain(pdfHex(SECRET));
    expect(raw).not.toContain(SECRET);
    expect(inkInside(renderPage(m, reopened, 0), 72, 177, 180, 197)).toBe(0);
  });

  it('encrypts on save (EPDF_SetEncryption) in a way qpdf can open with the password', () => {
    const doc = open(text);
    expect(m.EPDF_SetEncryption(doc, 'user', 'owner', 0xfffff0c4)).toBe(true);
    const encrypted = saveDoc(m, doc);
    const revision = /\/R\s+(\d)/.exec(latin1(encrypted))?.[1];
    const check = qpdf.run(['--password=user', '--check', '/e.pdf'], { '/e.pdf': encrypted });
    expect(check.code, check.stderr).toBe(0);
    expect(revision).toBe('6');
    expect(openDoc(m, encrypted).error).toBe(FPDF_ERR_PASSWORD);
  });

  it('removes encryption on save when opened with the password (unlock)', () => {
    const enc = qpdf
      .run(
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
      )
      .read('/e.pdf');
    const doc = open(enc, 'u');
    expect(m.EPDF_RemoveEncryption(doc)).toBe(true);
    const plain = saveDoc(m, doc);
    expect(latin1(plain)).not.toMatch(/\/Encrypt/);
    expect(m.FPDF_GetPageCount(open(plain))).toBe(3);
  });

  it.each([
    ...damagedFiles(),
    ['xref entries pointing at wrong offsets', shiftXrefOffsets] as const,
  ])('repairs a file with %s (open + save)', async (_label, damage) => {
    const doc = open(damage(text));
    expect(m.FPDF_GetPageCount(doc)).toBe(3);
    const repaired = saveDoc(m, doc);
    expect((await PDFDocument.load(repaired)).getPageCount()).toBe(3);
    const check = qpdf.run(['--check', '/r.pdf'], { '/r.pdf': repaired });
    expect(check.code, check.stderr).toBe(0);
  });

  it('imports (merges), deletes, rotates and moves pages', async () => {
    const dest = open(text);
    const src = open(await formPdf());
    const indices = m.pdfium.wasmExports.malloc(4);
    m.pdfium.setValue(indices, 0, 'i32');
    expect(m.FPDF_ImportPagesByIndex(dest, src, indices, 1, 3)).toBe(true);
    expect(m.FPDF_GetPageCount(dest)).toBe(4);

    m.FPDFPage_Delete(dest, 1);
    expect(m.FPDF_GetPageCount(dest)).toBe(3);

    withPage(m, dest, 0, (page) => m.FPDFPage_SetRotation(page, 1));
    m.pdfium.setValue(indices, 2, 'i32'); // move the form page first
    expect(m.FPDF_MovePages(dest, indices, 1, 0)).toBe(true);
    m.pdfium.wasmExports.free(indices);

    const result = await PDFDocument.load(saveDoc(m, dest));
    expect(result.getPageCount()).toBe(3);
    expect(result.getPage(1).getRotation().angle).toBe(90);
    // Finding: FPDF_ImportPages copies pages and their widget annotations but not the
    // AcroForm field tree: imported form fields are lost. Merge forms with another engine.
    expect(result.getForm().getFields()).toHaveLength(0);
  });

  it('flattens a filled form into page content', async () => {
    const filled = await PDFDocument.load(await formPdf());
    filled.getForm().getTextField('fullName').setText('Ibrahim');
    const doc = open(await filled.save());
    const FLAT_PRINT = 1;
    const FLATTEN_SUCCESS = 1;
    expect(withPage(m, doc, 0, (page) => m.FPDFPage_Flatten(page, FLAT_PRINT))).toBe(
      FLATTEN_SUCCESS,
    );
    const flat = open(saveDoc(m, doc));
    expect(pageText(m, flat, 0)).toContain('Ibrahim');
    expect(withPage(m, flat, 0, (page) => m.FPDFPage_GetAnnotCount(page))).toBe(0);
  });

  it('does not leak WASM memory when opening and closing many documents', () => {
    const cycle = (): void => {
      const { doc, free } = openDoc(m, text);
      pageText(m, doc, 0);
      free();
    };
    for (let i = 0; i < 50; i++) cycle(); // warm-up: heap grows to its working size
    const heap = m.pdfium.HEAPU8.length;
    for (let i = 0; i < 500; i++) cycle();
    expect(m.pdfium.HEAPU8.length).toBe(heap);
  });
});
