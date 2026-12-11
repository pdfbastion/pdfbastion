/**
 * A tiny TrueType font generated in code, for tests that embed font files: no third-party font
 * file in the repository. Every character given gets a glyph that is a filled box
 * (500 × 700 units in a 1000-unit em, advance 600); the space is empty. `.notdef` is empty too,
 * so a missing glyph draws nothing.
 */

const UNITS_PER_EM = 1000;
const ADVANCE = 600;
const BOX = { xMin: 50, yMin: 0, xMax: 550, yMax: 700 } as const;

class Writer {
  readonly #bytes: number[] = [];
  u8(value: number): this {
    this.#bytes.push(value & 0xff);
    return this;
  }
  u16(value: number): this {
    return this.u8(value >> 8).u8(value);
  }
  i16(value: number): this {
    return this.u16(value < 0 ? value + 0x10000 : value);
  }
  u32(value: number): this {
    return this.u16(Math.floor(value / 0x10000)).u16(value & 0xffff);
  }
  tag(tag: string): this {
    for (const char of tag) this.u8(char.charCodeAt(0));
    return this;
  }
  bytes(bytes: Iterable<number>): this {
    for (const byte of bytes) this.u8(byte);
    return this;
  }
  get length(): number {
    return this.#bytes.length;
  }
  done(): number[] {
    return this.#bytes;
  }
}

function checksum(bytes: readonly number[]): number {
  let sum = 0;
  for (let i = 0; i < bytes.length; i += 4) {
    const word =
      ((bytes[i] ?? 0) << 24) |
      ((bytes[i + 1] ?? 0) << 16) |
      ((bytes[i + 2] ?? 0) << 8) |
      (bytes[i + 3] ?? 0);
    sum = (sum + (word >>> 0)) >>> 0;
  }
  return sum;
}

function boxGlyph(): number[] {
  // One clockwise contour, four on-curve points, 16-bit signed coordinate deltas.
  const w = new Writer().i16(1).i16(BOX.xMin).i16(BOX.yMin).i16(BOX.xMax).i16(BOX.yMax);
  w.u16(3).u16(0); // endPtsOfContours, instructionLength
  w.bytes([1, 1, 1, 1]);
  for (const dx of [BOX.xMin, 0, BOX.xMax - BOX.xMin, 0]) w.i16(dx);
  for (const dy of [BOX.yMin, BOX.yMax - BOX.yMin, 0, BOX.yMin - BOX.yMax]) w.i16(dy);
  return w.done();
}

function cmap(codes: readonly number[]): number[] {
  // Format 4: one segment per character, glyph id = index + 1 (0 is .notdef).
  const segments = [
    ...codes.map((code, i) => ({ code, glyph: i + 1 })),
    { code: 0xffff, glyph: 0 },
  ];
  const segCount = segments.length;
  const searchRange = 2 * 2 ** Math.floor(Math.log2(segCount));
  const sub = new Writer()
    .u16(4)
    .u16(16 + segCount * 8)
    .u16(0)
    .u16(segCount * 2)
    .u16(searchRange)
    .u16(Math.log2(searchRange / 2))
    .u16(segCount * 2 - searchRange);
  for (const s of segments) sub.u16(s.code);
  sub.u16(0);
  for (const s of segments) sub.u16(s.code);
  for (const s of segments) sub.u16(s.code === 0xffff ? 1 : (s.glyph - s.code + 0x10000) % 0x10000);
  for (let i = 0; i < segCount; i += 1) sub.u16(0);
  return new Writer().u16(0).u16(1).u16(3).u16(1).u32(12).bytes(sub.done()).done();
}

function nameTable(names: Readonly<Record<number, string>>): number[] {
  const entries = Object.entries(names).map(([id, text]) => {
    const encoded: number[] = [];
    for (const char of text) encoded.push(char.charCodeAt(0) >> 8, char.charCodeAt(0) & 0xff);
    return { id: Number(id), encoded };
  });
  const w = new Writer()
    .u16(0)
    .u16(entries.length)
    .u16(6 + entries.length * 12);
  let offset = 0;
  for (const e of entries) {
    w.u16(3).u16(1).u16(0x409).u16(e.id).u16(e.encoded.length).u16(offset);
    offset += e.encoded.length;
  }
  for (const e of entries) w.bytes(e.encoded);
  return w.done();
}

/**
 * A TrueType font with a box glyph for each character of `characters` (BMP only).
 * Family "Bastion Test", PostScript name `BastionTest-Regular`, embedding allowed.
 */
export function testFont(characters: string): Uint8Array<ArrayBuffer> {
  const codes = [...new Set([...characters].map((char) => char.codePointAt(0) ?? 0))]
    .filter((code) => code > 0 && code < 0xffff)
    .sort((a, b) => a - b);
  const glyphCount = codes.length + 1;
  const glyphs = [[], ...codes.map((code) => (code === 0x20 ? [] : boxGlyph()))];

  const glyf = new Writer();
  const loca = new Writer().u32(0);
  for (const glyph of glyphs) {
    glyf.bytes(glyph);
    while (glyf.length % 4 !== 0) glyf.u8(0);
    loca.u32(glyf.length);
  }

  const hmtx = new Writer();
  for (const glyph of glyphs) hmtx.u16(ADVANCE).i16(glyph.length === 0 ? 0 : BOX.xMin);

  const first = codes[0] ?? 0x20;
  const last = codes.at(-1) ?? 0x20;
  const tables: Record<string, number[]> = {
    head: new Writer()
      .u32(0x00010000)
      .u32(0x00010000)
      .u32(0) // checkSumAdjustment, set below
      .u32(0x5f0f3cf5)
      .u16(0x000b)
      .u16(UNITS_PER_EM)
      .u32(0)
      .u32(0)
      .u32(0)
      .u32(0)
      .i16(BOX.xMin)
      .i16(BOX.yMin)
      .i16(BOX.xMax)
      .i16(BOX.yMax)
      .u16(0)
      .u16(8)
      .i16(2)
      .i16(1) // long loca offsets
      .i16(0)
      .done(),
    hhea: new Writer()
      .u32(0x00010000)
      .i16(800)
      .i16(-200)
      .i16(0)
      .u16(ADVANCE)
      .i16(0)
      .i16(ADVANCE - BOX.xMax)
      .i16(BOX.xMax)
      .i16(1)
      .i16(0)
      .i16(0)
      .i16(0)
      .i16(0)
      .i16(0)
      .i16(0)
      .i16(0)
      .u16(glyphCount)
      .done(),
    maxp: new Writer()
      .u32(0x00010000)
      .u16(glyphCount)
      .u16(4)
      .u16(1)
      .u16(0)
      .u16(0)
      .u16(2)
      .u16(0)
      .u16(0)
      .u16(0)
      .u16(0)
      .u16(0)
      .u16(0)
      .u16(0)
      .u16(0)
      .done(),
    'OS/2': new Writer()
      .u16(4)
      .i16(ADVANCE)
      .u16(400)
      .u16(5)
      .u16(0) // fsType 0: installable, embedding allowed
      .bytes(Array.from({ length: 16 }, () => 0))
      .i16(50)
      .i16(300)
      .i16(0)
      .bytes(Array.from({ length: 10 }, () => 0))
      .bytes(Array.from({ length: 16 }, () => 0))
      .tag('NONE')
      .u16(0x40)
      .u16(first)
      .u16(last)
      .i16(800)
      .i16(-200)
      .i16(0)
      .u16(800)
      .u16(200)
      .u32(1)
      .u32(0)
      .i16(500)
      .i16(700)
      .u16(0)
      .u16(0x20)
      .u16(1)
      .done(),
    hmtx: hmtx.done(),
    cmap: cmap(codes),
    loca: loca.done(),
    glyf: glyf.done(),
    name: nameTable({
      1: 'Bastion Test',
      2: 'Regular',
      4: 'Bastion Test Regular',
      6: 'BastionTest-Regular',
    }),
    post: new Writer()
      .u32(0x00030000)
      .u32(0)
      .i16(-100)
      .i16(50)
      .u32(0)
      .u32(0)
      .u32(0)
      .u32(0)
      .u32(0)
      .done(),
  };

  const tags = Object.keys(tables).sort();
  const searchRange = 16 * 2 ** Math.floor(Math.log2(tags.length));
  const header = new Writer()
    .u32(0x00010000)
    .u16(tags.length)
    .u16(searchRange)
    .u16(Math.log2(searchRange / 16))
    .u16(tags.length * 16 - searchRange);
  let offset = 12 + tags.length * 16;
  const body = new Writer();
  let headOffset = 0;
  for (const tag of tags) {
    const data = tables[tag] ?? [];
    if (tag === 'head') headOffset = offset;
    header.tag(tag).u32(checksum(data)).u32(offset).u32(data.length);
    body.bytes(data);
    while (body.length % 4 !== 0) body.u8(0);
    offset = 12 + tags.length * 16 + body.length;
  }
  const font = [...header.done(), ...body.done()];
  const adjustment = (0xb1b0afba - checksum(font) + 0x100000000) % 0x100000000;
  font[headOffset + 8] = adjustment >>> 24;
  font[headOffset + 9] = (adjustment >>> 16) & 0xff;
  font[headOffset + 10] = (adjustment >>> 8) & 0xff;
  font[headOffset + 11] = adjustment & 0xff;
  return new Uint8Array(font);
}
