/** `fromSVG()` through the public pipeline: what the page shows is read back with PDFium. */
import { PDFDocument, PDFRawStream } from '@cantoo/pdf-lib';
import { testFont } from '@pdfbastion/test-utils';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { FromSVGOptions } from '../../../api/operations.ts';
import type { PdfBastionWarning } from '../../../api/results.ts';
import { configure } from '../../../config.ts';
import { isPdfBastionError, type PdfBastionError } from '../../../errors.ts';
import { decodePng } from '../../../golden/golden.ts';
import { fromSVG, pdf, runRecipe } from '../../../pipeline.ts';

beforeAll(() => {
  configure({ workers: { enabled: false } });
});
afterAll(() => {
  configure({ workers: { enabled: true } });
});

const wrap = (content: string, size = '100'): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${size}" height="${size}">${content}</svg>`;

interface Drawn {
  readonly bytes: Uint8Array<ArrayBuffer>;
  readonly warnings: PdfBastionWarning[];
  /** The color of a point of the drawing, in pixels. */
  readonly at: (x: number, y: number) => string;
}

async function drawn(svg: string, options?: FromSVGOptions): Promise<Drawn> {
  const warnings: PdfBastionWarning[] = [];
  const bytes = await fromSVG({ text: svg }, options).save({
    onWarning: (warning) => warnings.push(warning),
  });
  const [image] = await pdf(bytes).toImages({ dpi: 96 });
  const { data, width } = await decodePng(image?.bytes ?? new Uint8Array());
  const at = (x: number, y: number): string => {
    const i = (y * width + x) * 4;
    // Two bits per channel: enough to tell colors apart, not to depend on a rounding.
    const names = [data[i], data[i + 1], data[i + 2]].map((v = 0) => Math.round(v / 85));
    return names.join('');
  };
  return { bytes, warnings, at };
}
const [WHITE, BLACK, RED, GREEN, BLUE] = ['333', '000', '300', '030', '003'];

async function failure(run: () => Promise<unknown>): Promise<PdfBastionError> {
  try {
    await run();
  } catch (error) {
    if (isPdfBastionError(error)) return error;
    throw error;
  }
  throw new Error('Expected a failure');
}

describe('fromSVG', () => {
  it('makes a page of the size of the drawing, or fits it on a page', async () => {
    const svg = wrap('<rect width="100" height="100" fill="red"/>');
    const [own] = (await fromSVG({ text: svg }).info()).pages;
    expect(own).toMatchObject({ width: 75, height: 75 });
    const wide = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100"/>';
    const [page] = (await fromSVG({ text: wide }, { pageSize: 'A4', margin: 20 }).info()).pages;
    expect((page?.width ?? 0) > (page?.height ?? 0)).toBe(true);
    const huge = wrap('', '100000');
    expect((await fromSVG({ text: huge }).info()).pages[0]?.width).toBeLessThanOrEqual(14_400);
    const units = '<svg xmlns="http://www.w3.org/2000/svg" width="1in" height="2.54cm"/>';
    expect((await fromSVG({ text: units }).info()).pages[0]).toMatchObject({
      width: 72,
      height: 72,
    });
  });

  it('draws shapes and paths, transformed, under their styles', async () => {
    const { at, warnings } = await drawn(
      wrap(`<style>.r{fill:red} g > .g{fill:rgb(0,255,0)} #b{fill:blue !important}</style>
        <rect class="r" x="5" y="5" width="20" height="20"/>
        <g transform="translate(40 5) scale(2)"><circle class="g" cx="5" cy="5" r="5"/></g>
        <path id="b" style="fill:red" d="M70 5h20v20h-20z"/>
        <path fill="none" stroke="red" stroke-width="6" d="M5 50 Q25 20 45 50 T85 50"/>
        <polygon points="5,70 25,70 25,90 5,90" fill="nonsense"/>
        <rect x="40" y="70" width="20" height="20" fill="var(--none, blue)"/>
        <rect x="70" y="70" width="20" height="20" fill="hsl(120 100% 50%)" display="none"/>`),
    );
    expect(warnings).toEqual([]);
    expect([at(15, 15), at(50, 15), at(80, 15)]).toEqual([RED, GREEN, BLUE]);
    expect([at(6, 48), at(45, 50), at(25, 35), at(25, 50)]).toEqual([RED, RED, RED, WHITE]);
    expect([at(15, 80), at(50, 80), at(80, 80)]).toEqual([BLACK, BLUE, WHITE]);
  });

  it('draws gradients, patterns, clips, masks and markers', async () => {
    const { at } = await drawn(
      wrap(`<defs>
        <linearGradient id="g"><stop offset=".5" stop-color="red"/><stop offset=".5" stop-color="blue"/></linearGradient>
        <linearGradient id="g2" xlink:href="#g" x2="0" y2="1"/>
        <linearGradient id="fade"><stop offset=".5" stop-color="red"/><stop offset=".5" stop-opacity="0"/></linearGradient>
        <pattern id="p" width="10" height="10" patternUnits="userSpaceOnUse"><rect width="5" height="10" fill="lime"/></pattern>
        <clipPath id="c"><rect x="5" y="35" width="10" height="20"/><circle cx="15" cy="45" r="8"/></clipPath>
        <mask id="m"><rect x="40" y="35" width="10" height="20" fill="white"/></mask>
        <marker id="k" markerWidth="10" markerHeight="10" refX="5" refY="5" markerUnits="userSpaceOnUse"><rect width="10" height="10" fill="blue"/></marker>
      </defs>
      <rect x="5" y="5" width="20" height="20" fill="url(#g)"/><rect x="30" y="5" width="20" height="20" fill="url(#g2)"/>
      <rect x="55" y="5" width="20" height="20" fill="url(#fade)"/><rect x="80" y="0" width="20" height="25" fill="url(#p)"/>
      <rect x="0" y="30" width="30" height="30" fill="red" clip-path="url(#c)"/>
      <rect x="40" y="35" width="20" height="20" fill="red" mask="url(#m)"/>
      <path d="M70 45H90" stroke="red" marker-end="url(#k)"/>
      <g opacity=".5"><rect x="5" y="70" width="20" height="20" fill="black"/><rect x="5" y="70" width="20" height="20" fill="black"/></g>`),
    );
    expect([at(8, 15), at(22, 15), at(40, 8), at(40, 22)]).toEqual([RED, BLUE, RED, BLUE]);
    expect([at(58, 15), at(72, 15), at(82, 10), at(87, 10)]).toEqual([RED, WHITE, GREEN, WHITE]);
    expect([at(8, 45), at(20, 45), at(2, 45), at(28, 45)]).toEqual([RED, RED, WHITE, WHITE]);
    expect([at(45, 45), at(55, 45), at(90, 48)]).toEqual([RED, WHITE, BLUE]);
    // One group: the two squares together are half transparent, not each.
    expect(at(15, 80)).toBe('222');
  });

  it('keeps texts as texts, in their place', async () => {
    const svg = wrap(
      `<text x="100" y="40" font-size="20" text-anchor="middle">Hello
        <tspan font-weight="bold">wide</tspan> world</text><text x="10" y="80">One</text>`,
      '200',
    );
    const pipeline = fromSVG({ text: svg });
    expect(await pipeline.toText()).toBe('Hello wide world\nOne');
    const runs = await pipeline.toText({ withPositions: true });
    const x = (start: string): number =>
      runs.find((run) => run.text.startsWith(start))?.area.x ?? 0;
    expect(Math.abs(x('One') - 7.5)).toBeLessThan(1);
    const first = x('Hello');
    expect(first).toBeGreaterThan(5);
    expect(first).toBeLessThan(35);
  });

  it('writes with the fonts given, and refuses or replaces what they lack', async () => {
    const svg = wrap('<text y="50" font-size="20">Ω</text>');
    const error = await failure(() => fromSVG({ text: svg }).save());
    expect([error.code, error.message]).toEqual([
      'INVALID_ARGUMENT',
      expect.stringContaining('fromSVG(): "Ω" (U+03A9)'),
    ]);
    const { warnings } = await drawn(svg, { missingCharacters: 'replace' });
    expect(warnings.map(({ code }) => code)).toEqual(['CHARACTERS_REPLACED']);
    const regular = testFont('Été');
    const text = await fromSVG(
      { text: wrap('<text y="50" font-size="20">Été</text>') },
      { fonts: { regular } },
    ).toText();
    expect(text).toBe('Été');
  });

  it('draws the images it holds or is given, and downloads none', async () => {
    const [image] = await fromSVG({
      text: wrap('<rect width="100" height="100" fill="red"/>'),
    }).toImages({
      dpi: 10,
    });
    const bytes = image?.bytes ?? new Uint8Array();
    const data = `data:image/png;base64,${btoa(String.fromCharCode(...bytes))}`;
    const svg = wrap(`<image x="5" y="5" width="20" height="20" href="${data}"/>
      <image x="40" y="5" width="20" height="20" xlink:href="logo.png"/>
      <image x="70" y="5" width="20" height="20" href="https://example.com/a.png"/>`);
    const { at, warnings } = await drawn(svg, { images: { 'logo.png': bytes } });
    expect([at(15, 15), at(50, 15), at(80, 15)]).toEqual([RED, RED, WHITE]);
    expect(warnings).toEqual([
      expect.objectContaining({
        code: 'IMAGE_NOT_INCLUDED',
        message: expect.stringContaining('https://example.com/a.png') as string,
      }),
    ]);
  });

  it('says what it leaves out', async () => {
    const { warnings } = await drawn(
      wrap(`<filter id="f"><feGaussianBlur stdDeviation="2"/></filter><rect filter="url(#f)" width="9" height="9"/>
        <foreignObject width="50" height="50"><div>Hi</div></foreignObject><script>alert(1)</script>
        <switch><foreignObject/><text y="50">Hi</text></switch><text><textPath href="#p">Round</textPath></text>`),
    );
    expect(warnings).toEqual([
      {
        code: 'SVG_PARTS_IGNORED',
        message:
          'Some parts of the SVG cannot be drawn, and were left out: filter effects, HTML (foreignObject), text along a path.',
      },
    ]);
  });

  it('puts groups and masks in the coordinates of the page, which every reader agrees on', async () => {
    const { bytes } = await drawn(
      wrap(`<linearGradient id="g"><stop stop-color="red"/><stop offset="1" stop-color="blue"/></linearGradient>
        <g transform="scale(2)" opacity=".5"><rect width="20" height="20" fill="url(#g)"/><rect width="9" height="9"/></g>`),
    );
    const { context } = await PDFDocument.load(bytes);
    const forms = context
      .enumerateIndirectObjects()
      .flatMap(([, object]) => (object instanceof PDFRawStream ? [object.dict.toString()] : []))
      .filter((dict) => dict.includes('/Subtype /Form'));
    expect(forms).toHaveLength(1);
    expect(forms[0]).toMatch(/\/BBox \[ 0 0 75 75 \]/);
  });

  it('refuses what is not a readable SVG', async () => {
    for (const [text, message] of [
      ['<html/>', 'it starts with <html>'],
      ['not xml', 'not valid XML'],
      ['<svg><g></svg>', 'mismatched tags'],
    ] as const) {
      const error = await failure(() => fromSVG({ text }).save());
      expect([error.code, error.message]).toEqual([
        'INVALID_INPUT',
        expect.stringContaining(message),
      ]);
    }
    const zipped = await failure(() => fromSVG(new Uint8Array([0x1f, 0x8b, 8, 0])).save());
    expect(zipped.message).toContain('.svgz');
  });

  it('stands drawings made to exhaust it', async () => {
    const bomb = Array.from(
      { length: 12 },
      (_, i) => `<g id="g${i + 1}">${`<use href="#g${i}"/>`.repeat(10)}</g>`,
    ).join('');
    const error = await failure(() =>
      fromSVG({
        text: wrap(`<defs><rect id="g0" width="1" height="1"/>${bomb}</defs><use href="#g12"/>`),
      }).save(),
    );
    expect(error.code).toBe('LIMIT_EXCEEDED');

    // Things that draw themselves, entities, and a style sheet with nothing at the end.
    const loops = `<!DOCTYPE svg [<!ENTITY a "aaaa"><!ENTITY b "&a;&a;">]>${wrap(`
      <g id="a"><use href="#a"/></g><use href="#b"/><symbol id="b"><use href="#b"/></symbol>
      <pattern id="p" width="1" height="1" href="#p"><rect width="9" height="9" fill="url(#p)"/></pattern>
      <mask id="m"><rect width="9" height="9" mask="url(#m)"/></mask>
      <clipPath id="c" clip-path="url(#c)"><rect width="9" height="9" clip-path="url(#c)"/></clipPath>
      <linearGradient id="l" href="#l"/><rect width="50" height="50" fill="url(#p)" mask="url(#m)" clip-path="url(#c)"/>
      <rect width="50" height="50" fill="url(#l)"/><path d="M0 0 1e400 5 nan"/><text>&b;ok</text>
      <style>a{b:c</style><style>@media {</style><style>${'('.repeat(20_000)}</style>`)}`;
    expect(await fromSVG({ text: loops }).toText()).toBe('ok');
    const deep = await failure(() =>
      fromSVG({ text: wrap('<g>'.repeat(5000) + '</g>'.repeat(5000)) }).save(),
    );
    expect(deep.message).toContain('nested too deep');
  }, 20_000);

  it('runs from a recipe, and only as its first step', async () => {
    const pipeline = fromSVG({ text: wrap('<text y="20">Kept</text>') }).rotate({ degrees: 90 });
    const recipe = pipeline.toRecipe();
    expect(recipe.steps[0]).toMatchObject({
      op: 'fromSVG',
      args: { source: { $input: 'input-1' } },
    });
    const source = new TextEncoder().encode(wrap('<text y="20">Kept</text>'));
    const result = await runRecipe(
      { ...recipe, output: { kind: 'text' } },
      { inputs: { [recipe.inputs[0]?.id ?? '']: source } },
    );
    expect(result).toMatchObject({ kind: 'text', text: 'Kept' });
    const error = await failure(() => fromSVG({ text: wrap('') }, { fontSize: 3 } as never).save());
    expect(error.message).toContain('unknown option "fontSize"');
  });
});
