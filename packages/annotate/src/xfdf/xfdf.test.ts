/**
 * `exportXfdf()` and `importXfdf()` through the public API: what is written, what is read back,
 * and what the drawn annotations look like.
 */
import type { PDFHexString } from '@cantoo/pdf-lib';
import { PDFArray, PDFDict, PDFName, PDFRef } from '@cantoo/pdf-lib';
import {
  isPdfBastionError,
  pdf,
  type PdfBastionError,
  type PdfBastionWarning,
  use,
} from '@pdfbastion/core';
import { corpusUrl, loadPdf, samplePdf } from '@pdfbastion/test-utils';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { decodePng, type Pixels } from '../../../core/src/golden/golden.ts';
import { shutdownWorkerPool } from '../../../core/src/runtime/run.ts';
import { annotatePlugin, exportXfdf } from '../index.ts';

const fsModule = 'node:fs/promises';
const fs = (await import(fsModule)) as { readFile: (url: URL) => Promise<Uint8Array> };

beforeAll(() => {
  use(annotatePlugin);
});

afterAll(async () => {
  await shutdownWorkerPool();
});

async function rejection(promise: Promise<unknown>): Promise<PdfBastionError> {
  try {
    await promise;
  } catch (error) {
    if (isPdfBastionError(error)) return error;
    throw error;
  }
  throw new Error('Expected a rejection');
}

const page = (pages = 1): Promise<Uint8Array<ArrayBuffer>> =>
  samplePdf({ pages, size: [200, 200] });
const file = (annotations: string, extra = ''): string =>
  `<?xml version="1.0" encoding="UTF-8"?><xfdf xmlns="http://ns.adobe.com/xfdf/">${extra}<annots>${annotations}</annots></xfdf>`;

async function annots(bytes: Uint8Array, number = 1): Promise<PDFDict[]> {
  const doc = await loadPdf(bytes);
  const array = doc.getPage(number - 1).node.Annots();
  return (array?.asArray() ?? []).map((entry) => doc.context.lookup(entry, PDFDict));
}

async function importInto(
  bytes: Uint8Array,
  xfdf: string,
  replace?: boolean,
): Promise<{ bytes: Uint8Array<ArrayBuffer>; warnings: PdfBastionWarning[] }> {
  const warnings: PdfBastionWarning[] = [];
  const out = await pdf(bytes)
    .importXfdf({ xfdf, ...(replace === undefined ? {} : { replace }) })
    .save({ onWarning: (warning) => warnings.push(warning) });
  return { bytes: out, warnings };
}

/** One pixel per point. */
async function render(bytes: Uint8Array): Promise<Pixels> {
  const [image] = await pdf(bytes).toImages({ dpi: 72 });
  return decodePng(image?.bytes ?? new Uint8Array());
}

const at = (pixels: Pixels, x: number, y: number): string => {
  const i = (y * pixels.width + x) * 4;
  const [r = 0, g = 0, b = 0] = pixels.data.slice(i, i + 3);
  if (r > 230 && g > 230 && b > 230) return 'white';
  if (r > 180 && g < 120 && b < 120) return 'red';
  if (r < 120 && g < 120 && b > 180) return 'blue';
  if (r > 200 && g > 200 && b < 120) return 'yellow';
  return `${r},${g},${b}`;
};

const COMMON = `page="0" title="Ann &amp; Bob" subject="Sub" date="D:20260102030405+01'00'" creationdate="D:20260101000000Z" flags="print,locked"`;
const COMMENT = '<contents>Line 1\nΩ &lt;b&gt; 日本</contents>';

/** One of each type: the file, then a point of the page and the color expected there. */
const TYPES: readonly [string, string, readonly (readonly [number, number, string])[]][] = [
  [
    'highlight',
    `<highlight ${COMMON} rect="20,150,120,170" name="n" color="#ffff00" coords="20,170,120,170,20,150,120,150">${COMMENT}</highlight>`,
    [
      [70, 40, 'yellow'],
      [70, 60, 'white'],
    ],
  ],
  [
    'underline',
    `<underline ${COMMON} rect="20,100,120,170" name="n" color="#ff0000" opacity="0.9" coords="20,170,120,170,20,100,120,100">${COMMENT}</underline>`,
    [
      [70, 92, 'red'],
      [70, 60, 'white'],
    ],
  ],
  [
    'strikeout',
    `<strikeout ${COMMON} rect="20,100,120,170" name="n" color="#ff0000" coords="20,170,120,170,20,100,120,100">${COMMENT}</strikeout>`,
    [
      [70, 65, 'red'],
      [70, 45, 'white'],
    ],
  ],
  [
    'squiggly',
    `<squiggly ${COMMON} rect="20,150,120,170" name="n" color="#ff0000" coords="20,170,120,170,20,150,120,150">${COMMENT}</squiggly>`,
    [[70, 35, 'white']],
  ],
  [
    'text',
    `<text ${COMMON} rect="20,150,40,170" name="n" color="#ffff00" icon="Help">${COMMENT}</text>`,
    [
      [22, 32, 'yellow'],
      [60, 40, 'white'],
    ],
  ],
  [
    'freetext',
    `<freetext ${COMMON} rect="20,100,120,170" name="n" color="#ffff00" width="4" justification="centered"><contents>Hi</contents><defaultappearance>/Helv 14 Tf 1 0 0 rg</defaultappearance></freetext>`,
    [
      [22, 60, 'red'],
      [30, 90, 'yellow'],
      [130, 60, 'white'],
    ],
  ],
  [
    'ink',
    `<ink ${COMMON} rect="15,95,125,105" name="n" color="#0000ff" width="6">${COMMENT}<inklist><gesture>20,100;120,100</gesture><gesture>20,50;120,50;120,20</gesture></inklist></ink>`,
    [
      [70, 100, 'blue'],
      [120, 165, 'blue'],
      [70, 120, 'white'],
    ],
  ],
  [
    'square',
    `<square ${COMMON} rect="20,100,120,170" name="n" color="#ff0000" interior-color="#ffff00" width="6" fringe="10,0,0,0">${COMMENT}</square>`,
    [
      [33, 60, 'red'],
      [70, 60, 'yellow'],
      [24, 60, 'white'],
    ],
  ],
  [
    'circle',
    `<circle ${COMMON} rect="20,100,120,200" name="n" color="#ff0000" width="6">${COMMENT}</circle>`,
    [
      [23, 50, 'red'],
      [70, 50, 'white'],
      [23, 3, 'white'],
    ],
  ],
  [
    'line',
    `<line ${COMMON} rect="10,90,130,110" name="n" color="#0000ff" interior-color="#ff0000" width="4" style="dash" dashes="50,20" head="None" tail="ClosedArrow" start="20,100" end="120,100">${COMMENT}</line>`,
    [
      [30, 100, 'blue'],
      [80, 100, 'white'],
      [112, 100, 'red'],
    ],
  ],
  [
    'polygon',
    `<polygon ${COMMON} rect="20,20,120,120" name="n" color="#ff0000" interior-color="#ffff00" width="4">${COMMENT}<vertices>20,20;120,20;120,120</vertices></polygon>`,
    [
      [100, 150, 'yellow'],
      [120, 130, 'red'],
      [40, 110, 'white'],
    ],
  ],
  [
    'polyline',
    `<polyline ${COMMON} rect="20,20,120,120" name="n" color="#ff0000" width="4" head="Circle" tail="OpenArrow">${COMMENT}<vertices>20,20;120,20;120,120</vertices></polyline>`,
    [
      [60, 180, 'red'],
      [120, 130, 'red'],
      [100, 150, 'white'],
    ],
  ],
];

describe('round trip', () => {
  it.each(TYPES)('%s: drawn, and the same after two trips', async (tag, xml, points) => {
    const { bytes, warnings } = await importInto(await page(), file(xml));
    expect(warnings).toEqual([]);
    const pixels = await render(bytes);
    for (const [x, y, color] of points) expect([x, y, at(pixels, x, y)]).toEqual([x, y, color]);

    const first = await exportXfdf(bytes);
    // Nothing of the file is lost, except the rectangle of shapes, recomputed.
    for (const [, key, value] of xml.matchAll(/ ([\w-]+)="([^"]*)"/g)) {
      if (key !== 'rect') expect(first).toContain(` ${key}="${value}"`);
    }
    const inner = /<contents>.*<\/contents>|<vertices>.*<\/vertices>|<gesture>.*<\/gesture>/s;
    expect(first).toContain(inner.exec(xml)?.[0]);
    expect(first).toContain(`<${tag} `);
    const again = await importInto(await page(), first);
    expect(await exportXfdf(again.bytes)).toBe(first);
  });

  it('keeps what addAnnotations makes', async () => {
    const source = await pdf(await page())
      .addAnnotations([
        { type: 'highlight', page: 1, areas: [{ x: 10, y: 10, width: 50, height: 10 }] },
        { type: 'note', page: 1, at: { x: 100, y: 10 }, text: 'A note' },
        { type: 'freeText', page: 1, area: { x: 10, y: 70, width: 80, height: 30 }, text: 'Free' },
      ])
      .save();
    const { bytes } = await importInto(await page(), await exportXfdf(source));
    const [before, after] = await Promise.all([render(source), render(bytes)]);
    for (const [x, y] of [
      [30, 15],
      [102, 12],
      [150, 150],
    ] as const) {
      expect(at(after, x, y)).toBe(at(before, x, y));
    }
  });

  it('places annotations on rotated and shifted pages', async () => {
    const rotated = await fs.readFile(corpusUrl('rotated.pdf'));
    const area = { x: 0, y: 0, width: 60, height: 40 };
    const source = await pdf(rotated)
      .addAnnotations([
        ...[1, 2, 3, 4].flatMap((number) => [
          { type: 'highlight' as const, page: number, areas: [area] },
          { type: 'freeText' as const, page: number, area: { ...area, y: 60 }, text: 'Upright' },
        ]),
      ])
      .save();
    const { bytes } = await importInto(rotated, await exportXfdf(source));
    const draw = async (input: Uint8Array): Promise<Pixels[]> =>
      Promise.all((await pdf(input).toImages({ dpi: 72 })).map((image) => decodePng(image.bytes)));
    for (const pixels of await draw(bytes)) {
      expect(at(pixels, 55, 35)).toBe('yellow');
      expect(at(pixels, 70, 10)).toBe('white');
    }
  });
});

describe('exportXfdf', () => {
  const two = file(
    '<text page="0" rect="0,0,20,20" name="a"/><square page="1" rect="0,0,20,20" name="b"/><circle page="1" rect="0,0,20,20" name="c"/>',
  );

  it('selects pages and types', async () => {
    const { bytes } = await importInto(await page(2), two);
    const names = async (options: Parameters<typeof exportXfdf>[1]): Promise<string[]> =>
      [...(await exportXfdf(bytes, options)).matchAll(/ name="(\w)"/g)].map((m) => m[1] ?? '');
    expect(await names({})).toEqual(['a', 'b', 'c']);
    expect(await names({ pages: '2' })).toEqual(['b', 'c']);
    expect(await names({ types: ['note', 'circle'] })).toEqual(['a', 'c']);
    expect((await rejection(exportXfdf(bytes, { types: 'note' as never }))).code).toBe(
      'INVALID_ARGUMENT',
    );
  });

  it('warns about what XFDF does not carry', async () => {
    const image = (await pdf(await page()).toImages({ dpi: 10 }))[0]?.bytes ?? new Uint8Array();
    const stamped = await pdf(await page())
      .addAnnotations([
        {
          type: 'stamp',
          page: 1,
          area: { x: 0, y: 0, width: 20, height: 20 },
          image,
        },
      ])
      .save();
    const warnings: PdfBastionWarning[] = [];
    const xfdf = await exportXfdf(stamped, { onWarning: (warning) => warnings.push(warning) });
    expect(xfdf).not.toContain('stamp');
    expect(warnings.map((w) => [w.code, w.message])).toEqual([
      ['ANNOTATION_NOT_EXCHANGED', expect.stringContaining('1 stamp')],
    ]);
    // Leaving a type out on purpose is not worth a warning.
    warnings.length = 0;
    await exportXfdf(stamped, { types: ['note'], onWarning: (w) => warnings.push(w) });
    expect(warnings).toEqual([]);
  });

  it('asks for the password of an encrypted file', async () => {
    const encrypted = await fs.readFile(corpusUrl('encrypted-aes256.pdf'));
    expect((await rejection(exportXfdf(encrypted))).code).toBe('PASSWORD_REQUIRED');
  });
});

describe('importXfdf', () => {
  it('keeps answers, also when they come first, and popups', async () => {
    const { bytes } = await importInto(
      await page(),
      file(
        `<text page="0" rect="0,0,20,20" name="answer" inreplyto="first"><contents>Yes</contents></text>
         <text page="0" rect="0,0,20,20" name="grouped" inreplyto="first" replyType="group"/>
         <text page="0" rect="0,0,20,20" name="first"><popup page="0" rect="50,50,150,100" open="yes"/></text>`,
      ),
    );
    const dicts = await annots(bytes);
    const [answer, grouped, first, popup] = dicts;
    expect(answer?.lookup(PDFName.of('IRT'))).toBe(first);
    expect(answer?.get(PDFName.of('RT'))).toBe(PDFName.of('R'));
    expect(grouped?.get(PDFName.of('RT'))).toBe(PDFName.of('Group'));
    expect(first?.lookup(PDFName.of('Popup'))).toBe(popup);
    expect(popup?.lookup(PDFName.of('Parent'))).toBe(first);
    const xfdf = await exportXfdf(bytes);
    expect(xfdf).toContain('inreplyto="first" replyType="group"');
    expect(xfdf).toContain('<popup page="0" rect="50,50,150,100" open="yes"/>');
  });

  it('replaces the annotation of the same name, and keeps the answers to it', async () => {
    const note = (text: string, extra = ''): string =>
      `<text page="0" rect="0,0,20,20" name="a"><contents>${text}</contents>${extra}</text>`;
    const start = await importInto(
      await page(),
      file(
        `${note('Old', '<popup page="0" rect="50,50,90,90"/>')}<text page="0" rect="30,0,50,20" name="b" inreplyto="a"/>`,
      ),
    );
    const replaced = await importInto(start.bytes, file(note('New')));
    const xfdf = await exportXfdf(replaced.bytes);
    expect(xfdf).toContain('New');
    expect(xfdf).not.toContain('Old');
    expect(xfdf).toContain('inreplyto="a"');
    expect(await annots(replaced.bytes)).toHaveLength(2);

    const both = await exportXfdf((await importInto(start.bytes, file(note('New')), false)).bytes);
    expect(both).toContain('Old');
    expect(both).toContain('New');
    expect(both.match(/ name="a"/g)).toHaveLength(1);
  });

  it('gives annotations without a name a stable one, so a second import adds nothing', async () => {
    const source = await pdf(await page())
      .addAnnotations([
        { type: 'note', page: 1, at: { x: 10, y: 10 }, text: 'Same' },
        { type: 'note', page: 1, at: { x: 10, y: 10 }, text: 'Same' },
      ])
      .save();
    const xfdf = await exportXfdf(source);
    expect(new Set([...xfdf.matchAll(/ name="([^"]+)"/g)].map((m) => m[1])).size).toBe(2);
    expect(await annots((await importInto(source, xfdf)).bytes)).toHaveLength(2);
  });

  it('leaves out what it cannot import, with a warning', async () => {
    const { bytes, warnings } = await importInto(
      await page(),
      file(
        `<stamp page="0" rect="0,0,9,9"/><highlight page="0" rect="0,0,9,9"/><text page="7" rect="0,0,9,9"/>
         <ink page="0"><inklist><gesture>1,2;oops</gesture></inklist></ink><square page="-1" rect="0,0,9,9"/>
         <circle page="0" rect="0,0,9,9" width="-4" color="red" opacity="7" date="yesterday"/>`,
        '<fields><field name="a"><value>1</value></field></fields>',
      ),
    );
    expect(
      (await annots(bytes)).map((dict) => dict.get(PDFName.of('Subtype'))?.toString()),
    ).toEqual(['/Circle']);
    expect(warnings.map((warning) => warning.code)).toEqual([
      'ANNOTATION_NOT_EXCHANGED',
      'FORM_VALUES_IGNORED',
    ]);
    expect(warnings[0]?.message).toContain(
      '1 stamp, 1 highlight, 1 ink, 1 square, 1 on pages the document does not have',
    );
  });

  it('reads rich text, quads in the order of the specification, and ISO dates', async () => {
    const { bytes } = await importInto(
      await page(),
      file(
        `<highlight page="0" color="#FFFF00" date="2026-01-02T03:04:05Z" coords="20,150,120,150,120,170,20,170">
          <contents-richtext><body xmlns="http://www.w3.org/1999/xhtml"><p>One <b>two</b></p><p>Three</p></body></contents-richtext></highlight>`,
      ),
    );
    expect(at(await render(bytes), 110, 35)).toBe('yellow');
    const [dict] = await annots(bytes);
    expect((dict?.lookup(PDFName.of('Contents')) as PDFHexString).decodeText()).toBe(
      'One two\nThree',
    );
    expect((dict?.lookup(PDFName.of('M')) as PDFHexString).decodeText()).toBe('D:20260102030405Z');
  });

  it('adds free text the standard fonts cannot write, with a warning', async () => {
    const { bytes, warnings } = await importInto(
      await page(),
      file('<freetext page="0" rect="0,0,90,90"><contents>日本</contents></freetext>'),
    );
    expect(warnings.map((warning) => warning.code)).toEqual(['ANNOTATION_NOT_DRAWN']);
    const [dict] = await annots(bytes);
    expect(dict?.has(PDFName.of('AP'))).toBe(false);
    expect(await exportXfdf(bytes)).toContain('日本');
  });

  it('does not let texts of the file reach the structure of the PDF', async () => {
    const { bytes } = await importInto(
      await page(),
      file(
        `<text page="0" rect="0,0,20,20" name="a) /JS (x" icon="Note /AA &lt;&lt;&gt;&gt;"/>
         <freetext page="0" rect="0,0,90,90"><contents>Hi</contents><defaultappearance>/Helv 12 Tf (x) Tj 1 0 0 rg</defaultappearance></freetext>`,
      ),
    );
    const [note, free] = await annots(bytes);
    expect(note?.get(PDFName.of('Name'))).toBe(PDFName.of('Comment'));
    expect(note?.has(PDFName.of('AA'))).toBe(false);
    expect(free?.lookup(PDFName.of('DA'))?.toString()).not.toContain('Tj');
    expect(note?.lookup(PDFName.of('Rect'), PDFArray).size()).toBe(4);
    expect(note?.lookup(PDFName.of('AP'), PDFDict).get(PDFName.of('N'))).toBeInstanceOf(PDFRef);
  });

  it.each([
    ['another XML file', '<svg/>', 'not an XFDF file'],
    ['something else', '%FDF-1.2', 'not valid XML'],
    ['a document type', '<!DOCTYPE xfdf><xfdf/>', 'document type'],
  ])('refuses %s', async (_, xfdf, message) => {
    const error = await rejection(importInto(await page(), xfdf));
    expect(error.code).toBe('INVALID_ARGUMENT');
    expect(error.message).toContain(message);
  });
});
