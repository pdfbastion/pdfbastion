import { describe, expect, it } from 'vitest';

import { glyphlessFont } from './glyphless-font.ts';

describe('glyphlessFont', () => {
  it('is a TrueType file with valid checksums', () => {
    const font = glyphlessFont();
    const view = new DataView(font.buffer);
    const sum = (from: number, length: number): number => {
      let total = 0;
      for (let i = from; i < from + length; i += 4) total = (total + view.getUint32(i)) >>> 0;
      return total;
    };
    expect(view.getUint32(0)).toBe(0x00010000);
    expect(font.length % 4).toBe(0);
    // The whole file sums to this number, thanks to the adjustment in `head`.
    expect(sum(0, font.length)).toBe(0xb1b0afba);
    const tags: string[] = [];
    for (let i = 0; i < view.getUint16(4); i += 1) {
      const entry = 12 + i * 16;
      const tag = String.fromCharCode(...font.subarray(entry, entry + 4));
      tags.push(tag);
      const [offset, length] = [view.getUint32(entry + 8), view.getUint32(entry + 12)];
      expect(offset % 4).toBe(0);
      expect(offset + length).toBeLessThanOrEqual(font.length);
      if (tag !== 'head') {
        expect(sum(offset, Math.ceil(length / 4) * 4), tag).toBe(view.getUint32(entry + 4));
      }
    }
    expect(tags).toEqual(['glyf', 'head', 'hhea', 'hmtx', 'loca', 'maxp']);
  });
});
