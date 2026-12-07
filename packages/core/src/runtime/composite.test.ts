import { describe, expect, it } from 'vitest';

import { parseColor } from './color.ts';
import { composite } from './render.ts';

function bitmap(...pixels: number[][]): { data: Uint8ClampedArray; width: number; height: number } {
  return { data: new Uint8ClampedArray(pixels.flat()), width: pixels.length, height: 1 };
}

describe('render background', () => {
  it('parses #rgb, #rrggbb and #rrggbbaa', () => {
    expect(parseColor('#f80')).toEqual([255, 136, 0, 255]);
    expect(parseColor('#102030')).toEqual([16, 32, 48, 255]);
    expect(parseColor('#10203080')).toEqual([16, 32, 48, 128]);
  });

  it('puts pixels over the background color', () => {
    const image = bitmap([0, 0, 0, 0], [255, 0, 0, 255], [0, 0, 255, 128]);
    composite(image, '#ffffff');
    expect([...image.data]).toEqual([255, 255, 255, 255, 255, 0, 0, 255, 127, 127, 255, 255]);
  });

  it('keeps transparency for a transparent or translucent background', () => {
    const untouched = bitmap([1, 2, 3, 4]);
    composite(untouched, 'transparent');
    expect([...untouched.data]).toEqual([1, 2, 3, 4]);
    const translucent = bitmap([0, 0, 0, 0]);
    composite(translucent, '#00ff0080');
    expect([...translucent.data]).toEqual([0, 255, 0, 128]);
  });
});
