import { describe, expect, it } from 'vitest';

import { parseHocr } from './hocr.ts';

const word = (title: string, text: string): string =>
  `<span class='ocrx_word' id='w' title='${title}'>${text}</span>`;

describe('parseHocr', () => {
  it('reads words, confidence, baseline and size', () => {
    const lines = parseHocr(`<div class='ocr_page' id='p' title='image ""; bbox 0 0 900 400'>
      <p class='ocr_par' dir='rtl' id='q' title="bbox 100 50 700 90">
      <span class='ocr_line' id='l1' title="bbox 100 50 500 90; baseline 0.01 -8; x_size 38; x_descenders 9; x_ascenders 8">
        ${word('bbox 100 52 200 84; x_wconf 96', 'Dupont')}
        ${word('bbox 220 52 300 84; x_wconf 0', '<strong>&amp; l&#39;&lt;A&gt;</strong>')}
      </span>
      <span class='ocr_header' id='l2' title="bbox 10 100 40 300; textangle 90; x_size 30; x_descenders 6; x_ascenders 7">
        ${word('bbox 10 100 40 300; x_wconf 91', 'Marge')}
      </span></p></div>`);
    expect(lines).toEqual([
      {
        words: [
          { text: 'Dupont', left: 100, top: 52, right: 200, bottom: 84, confidence: 0.96 },
          { text: "& l'<A>", left: 220, top: 52, right: 300, bottom: 84, confidence: 0 },
        ],
        baseline: 81,
        slope: 0.01,
        size: 38,
        descent: 9,
        angle: 0,
      },
      {
        words: [{ text: 'Marge', left: 10, top: 100, right: 40, bottom: 300, confidence: 0.91 }],
        baseline: 0,
        slope: 0,
        size: 30,
        descent: 6,
        angle: 90,
      },
    ]);
  });

  it('leaves out empty words and lines', () => {
    expect(
      parseHocr(`<span class='ocr_line' id='l' title="bbox 0 0 10 10">
        ${word('bbox 0 0 10 10; x_wconf 95', ' ')}${word('bbox 5 5 5 9; x_wconf 95', 'a')}</span>`),
    ).toEqual([]);
    expect(parseHocr('')).toEqual([]);
  });
});
