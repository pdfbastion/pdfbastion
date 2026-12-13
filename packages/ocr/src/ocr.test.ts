/**
 * `ocr` through the public pipeline, on pages that only hold a picture of text, with the official
 * French and Arabic language files (`pnpm ocr:languages`).
 */
import { degrees, PDFDocument, StandardFonts } from '@cantoo/pdf-lib';
import {
  configure,
  isPdfBastionError,
  openDocument,
  pdf,
  type PdfBastionWarning,
  runRecipe,
  use,
} from '@pdfbastion/core';
import { securePlugin } from '@pdfbastion/secure';
import { languageUrl } from '@pdfbastion/test-utils';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { decodePng, diffRatio } from '../../core/src/golden/golden.ts';
import { ocrPlugin } from './index.ts';

// Node only: a variable keeps the browser type check from resolving the module.
const fsModule = 'node:fs/promises';
const { readFile } = (await import(fsModule)) as {
  readFile: (url: URL) => Promise<Uint8Array>;
};

const LINES = ['Contrat de location', 'Le dépôt de garantie est versé', 'Facture 2026-0417 payée'];

let french: Uint8Array;
let arabic: Uint8Array;

beforeAll(async () => {
  use(ocrPlugin, securePlugin);
  const load = (language: 'ara' | 'fra'): Promise<Uint8Array> =>
    readFile(languageUrl(language)).catch((cause: unknown) => {
      throw new Error('Language files are missing: run `pnpm ocr:languages` first.', { cause });
    });
  [french, arabic] = await Promise.all([load('fra'), load('ara')]);
});

afterEach(() => {
  configure({ workers: { enabled: true, max: 4 } });
});

/** The picture of a page with these lines, one every 40 points from the top. */
async function picture(lines: readonly string[], dpi = 200): Promise<Uint8Array> {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([400, 200]);
  lines.forEach((line, i) => {
    page.drawText(line, { x: 30, y: 150 - i * 40, size: 16, font });
  });
  const [image] = await pdf(await doc.save()).toImages({ dpi });
  return image?.bytes ?? new Uint8Array();
}

interface ScanPage {
  readonly lines: readonly string[];
  /** Text of the page itself, under the picture's lines. */
  readonly text?: string;
  /** Degrees clockwise the picture is turned by, as when the sheet was fed sideways. */
  readonly sideways?: 0 | 90 | 180 | 270;
  /** The page's `/Rotate`. */
  readonly rotate?: 0 | 90 | 180 | 270;
  /** Corner of the page in user space. */
  readonly origin?: number;
}

async function scan(...pages: readonly ScanPage[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const { lines, text, sideways = 0, rotate = 0, origin = 0 } of pages) {
    const image = await doc.embedPng(await picture(lines));
    const size: [number, number] = sideways % 180 === 0 ? [400, 200] : [200, 400];
    const page = doc.addPage(size);
    page.setMediaBox(origin, origin, ...size);
    const corner = { 0: [0, 0], 90: [0, 400], 180: [400, 200], 270: [200, 0] }[sideways];
    page.drawImage(image, {
      x: origin + (corner[0] ?? 0),
      y: origin + (corner[1] ?? 0),
      width: 400,
      height: 200,
      rotate: degrees(-sideways),
    });
    if (text !== undefined) page.drawText(text, { x: origin + 30, y: origin + 20, size: 16, font });
    page.setRotation(degrees(rotate));
  }
  return doc.save();
}

async function ocr(
  input: Uint8Array,
  options: { force?: boolean; pages?: string; dpi?: number; language?: Uint8Array } = {},
): Promise<{ out: Uint8Array; text: string[]; warnings: PdfBastionWarning[] }> {
  const warnings: PdfBastionWarning[] = [];
  const out = await pdf(input)
    .ocr({ language: french, ...options })
    .save({ onWarning: (warning) => warnings.push(warning) });
  return { out, text: (await pdf(out).toText()).split(/[\n\f]/).filter(Boolean), warnings };
}

describe('ocr', () => {
  it('makes a scan searchable without changing what it shows', async () => {
    const input = await scan({ lines: LINES });
    expect(await pdf(input).toText()).toBe('');
    const { out, text, warnings } = await ocr(input);
    expect(text).toEqual(LINES);
    expect(warnings).toEqual([]);

    const [before, after] = await Promise.all(
      [input, out].map(async (bytes) =>
        decodePng((await pdf(bytes).toImages({ dpi: 100 }))[0]?.bytes ?? new Uint8Array()),
      ),
    );
    if (!before || !after) throw new Error('No image');
    expect(diffRatio(after, before, 0)).toBe(0);

    // The words are where the picture shows them: baseline at y = 200 - 110 = 90.
    await using doc = await openDocument(out);
    const [hit] = await doc.search('dépôt de garantie');
    const box = hit?.areas[0];
    expect(box?.x).toBeGreaterThan(48);
    expect(box?.x).toBeLessThan(56);
    expect(box?.y).toBeLessThan(79);
    expect((box?.y ?? 0) + (box?.height ?? 0)).toBeGreaterThan(93);
    expect(box?.height).toBeLessThan(30);
  });

  it.each([
    { sideways: 90, rotate: 0, origin: 0 },
    { sideways: 180, rotate: 0, origin: 0 },
    { sideways: 270, rotate: 0, origin: 0 },
    { sideways: 90, rotate: 270, origin: 0 },
    { sideways: 0, rotate: 90, origin: 0 },
    { sideways: 0, rotate: 180, origin: 35 },
  ] as const)(
    'reads a picture turned by $sideways° on a page with /Rotate $rotate, from $origin',
    async (page) => {
      const { out, text } = await ocr(await scan({ lines: LINES, ...page }));
      // Lines that run up or down come out of PDFium in one, whatever the software that wrote them.
      for (const line of LINES) expect(text.join('\n')).toContain(line);

      // Redacting a word covers it in the picture, and nothing else.
      const redacted = await pdf(out)
        .redact({ text: ['Facture 2026-0417'] })
        .save();
      const again = await ocr(redacted, { force: true });
      expect(again.text.join('\n')).not.toContain('2026');
      expect(await pdf(redacted).toText()).toContain(LINES[0]);
      expect(await pdf(redacted).toText()).toContain(LINES[1]);
    },
  );

  it('redacts what it found, in the picture too', async () => {
    const { out } = await ocr(await scan({ lines: LINES }));
    const redacted = await pdf(out)
      .redact({ text: ['2026-0417'] })
      .save();
    expect(await pdf(redacted).toText()).not.toContain('0417');
    const [image] = await pdf(redacted).extractImages();
    // The picture alone, read again.
    const doc = await PDFDocument.create();
    doc.addPage([400, 200]).drawImage(await doc.embedPng(image?.bytes ?? new Uint8Array()), {
      x: 0,
      y: 0,
      width: 400,
      height: 200,
    });
    const { text } = await ocr(await doc.save());
    expect(text.join('\n')).not.toMatch(/\d{2}/);
    expect(text.join('\n')).toContain('Facture');
    expect(text).toContain(LINES[1]);
  });

  it('writes Arabic so that it can be searched', async () => {
    const image = await readFile(new URL('./fixtures/arabic.png', import.meta.url));
    const doc = await PDFDocument.create({ updateMetadata: false });
    const page = doc.addPage([360, 82.5]);
    page.drawImage(await doc.embedPng(image), { x: 0, y: 0, width: 360, height: 82.5 });
    const { out, text } = await ocr(await doc.save(), { language: arabic });
    // The engine misses a letter of the fourth word.
    expect(text[0]).toMatch(/^عقد إيجار بين \S+ والمستأجر$/);
    expect(text[1]).toBe('صدرت الفاتورة رقم 417 في 14 مارس 2026');
    await using opened = await openDocument(out);
    const [hit] = await opened.search('الفاتورة رقم');
    const box = hit?.areas[0];
    expect(box?.x).toBeGreaterThan(255);
    expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThan(318);
  });

  it('skips pages that have text, unless forced, and says when it finds none', async () => {
    const input = await scan(
      { lines: ['Page sans texte'] },
      { lines: ['Le texte du scan'], text: 'Tampon' },
      { lines: [] },
    );
    const first = await ocr(input);
    expect(first.text).toEqual(['Page sans texte', 'Tampon']);
    expect(first.warnings.map(({ code, page }) => [code, page])).toEqual([
      ['OCR_PAGE_SKIPPED', 2],
      ['OCR_NO_TEXT', 3],
    ]);

    const forced = await ocr(input, { force: true });
    expect(forced.text.sort()).toEqual(['Le texte du scan', 'Page sans texte', 'Tampon']);
    expect(forced.warnings.map(({ code, page }) => [code, page])).toEqual([['OCR_NO_TEXT', 3]]);

    const second = await ocr(input, { pages: '2' });
    expect(second.text).toEqual(['Tampon']);
    expect(second.warnings.map(({ page }) => page)).toEqual([2]);
  });

  it.each([100, 300, 600])('reads at %i dpi when asked', async (dpi) => {
    const { text } = await ocr(await scan({ lines: LINES }), { dpi });
    expect(text[0]).toBe(LINES[0]);
  });

  it('gives the same file with and without workers, with progress for each page', async () => {
    const input = await scan(...LINES.map((line) => ({ lines: [line] })));
    const run = async (): Promise<{ out: Uint8Array; steps: number[] }> => {
      const steps: number[] = [];
      const out = await pdf(input)
        .ocr({ language: french })
        .save({
          deterministic: true,
          onProgress: ({ percent, op }) => {
            if (op === 'ocr' && percent !== steps.at(-1)) steps.push(percent);
          },
        });
      return { out, steps };
    };
    configure({ workers: { max: 2 } });
    const inWorkers = await run();
    configure({ workers: { enabled: false } });
    const inline = await run();
    expect(inline.out).toEqual(inWorkers.out);
    expect((await pdf(inline.out).toText()).split('\f').filter(Boolean)).toEqual(LINES);
    for (const { steps } of [inWorkers, inline]) expect(steps).toEqual([33, 44, 56, 67]);
  });

  it.each([true, false])('stops when aborted (workers: %s)', async (enabled) => {
    configure({ workers: { enabled, max: 1 } });
    const input = await scan(...Array.from({ length: 6 }, () => ({ lines: LINES })));
    const controller = new AbortController();
    let pages = 0;
    const error: unknown = await pdf(input)
      .ocr({ language: french })
      .save({
        signal: controller.signal,
        onProgress: ({ op, percent }) => {
          if (op !== 'ocr' || percent <= 33) return;
          pages += 1;
          controller.abort();
        },
      })
      .catch((cause: unknown) => cause);
    expect(isPdfBastionError(error, 'ABORTED')).toBe(true);
    expect(pages).toBe(1);
  });

  it.each([true, false])('explains a bad language file (workers: %s)', async (enabled) => {
    configure({ workers: { enabled } });
    const input = await scan({ lines: LINES });
    const run = (language: Uint8Array): Promise<unknown> =>
      pdf(input)
        .ocr({ language })
        .save()
        .catch((cause: unknown) => cause);
    const garbage = await run(new Uint8Array(1000).fill(7));
    expect(garbage).toMatchObject({ code: 'INVALID_ARGUMENT', details: { path: 'language' } });
    const compressed = await run(new Uint8Array([0x1f, 0x8b, 8, 0]));
    expect(compressed).toMatchObject({ code: 'INVALID_ARGUMENT' });
    expect(String(compressed)).toContain('decompress');
  });

  it('runs from a recipe, with the language file as an input', async () => {
    const input = await scan({ lines: LINES });
    const recipe = pdf(input).ocr({ language: french, pages: 'first', dpi: 200 }).toRecipe();
    const step = recipe.steps[0];
    expect(step).toMatchObject({ op: 'ocr', args: { pages: 'first', dpi: 200 } });
    const [main, language] = recipe.inputs;
    if (!main || !language) throw new Error('Two inputs expected');
    expect(language.kind).toBe('file');
    const result = await runRecipe(recipe, {
      inputs: { [main.id]: input, [language.id]: french },
    });
    if (result.kind !== 'pdf') throw new Error('A PDF expected');
    expect(await pdf(result.bytes).toText()).toContain(LINES[1]);
  });

  it('refuses invalid options', async () => {
    const input = await scan({ lines: LINES });
    const error: unknown = await pdf(input)
      .ocr({ language: french, dpi: 10 })
      .save()
      .catch((cause: unknown) => cause);
    expect(isPdfBastionError(error, 'INVALID_ARGUMENT')).toBe(true);
  });
});
