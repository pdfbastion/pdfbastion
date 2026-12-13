/**
 * The font of the recognized text: an empty glyph for every character, and a narrower one for spaces. Viewers need a
 * font to select and search text, but the text is invisible: the page shows the scan.
 */

const UNITS_PER_EM = 1000;

/** Width of every character, in thousandths of the font size. @internal */
export const ADVANCE = 500;
/** Width of a space: narrow, so that it does not cover the next word. @internal */
export const SPACE_ADVANCE = 200;
/** Highest and lowest point of the text, in thousandths of the font size. @internal */
export const ASCENT = 800;
/** @internal */
export const DESCENT = -200;

/** Glyph 0 is `.notdef`, which must not be used for real characters. @internal */
export const GLYPHS = { character: 1, space: 2 } as const;
const GLYPH_COUNT = 3;

/** Big-endian 16-bit words: every TrueType field here is one or two of them. */
function words(...values: readonly number[]): number[] {
  return values.flatMap((value) => [(value >> 8) & 0xff, value & 0xff]);
}

function checksum(bytes: readonly number[]): number {
  let sum = 0;
  for (let i = 0; i < bytes.length; i += 4) {
    for (let j = 0; j < 4; j += 1) sum += (bytes[i + j] ?? 0) * 2 ** (24 - 8 * j);
  }
  return sum % 2 ** 32;
}

function long(value: number): number[] {
  return words(Math.floor(value / 0x10000), value % 0x10000);
}

/** The tables an embedded CIDFontType2 needs (PDF 32000-1, 9.9), in the order of their tags. */
const TABLES: readonly (readonly [tag: string, bytes: readonly number[]])[] = [
  // One unused byte group: some readers refuse an empty table.
  ['glyf', words(0, 0)],
  [
    'head',
    [
      ...words(1, 0, 1, 0, 0, 0, 0x5f0f, 0x3cf5), // versions, checksum adjustment, magic number
      ...words(0b1011, UNITS_PER_EM, 0, 0, 0, 0, 0, 0, 0, 0), // flags, dates
      ...words(0, DESCENT, ADVANCE, ASCENT), // bounding box
      ...words(0, 8, 2, 0, 0), // style, smallest size, direction, short offsets, glyph format
    ],
  ],
  ['hhea', words(1, 0, ASCENT, DESCENT, 0, ADVANCE, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, GLYPH_COUNT)],
  ['hmtx', words(ADVANCE, 0, ADVANCE, 0, SPACE_ADVANCE, 0)],
  ['loca', words(0, 0, 0, 0)],
  ['maxp', words(1, 0, GLYPH_COUNT, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0)],
];

/** The TrueType file. @internal */
export function glyphlessFont(): Uint8Array {
  const header = words(1, 0, TABLES.length, 64, 2, TABLES.length * 16 - 64);
  const body: number[] = [];
  const start = header.length + TABLES.length * 16;
  let head = 0;
  for (const [tag, bytes] of TABLES) {
    const offset = start + body.length;
    if (tag === 'head') head = offset;
    header.push(...[...tag].map((char) => char.charCodeAt(0)));
    header.push(...long(checksum(bytes)), ...long(offset), ...long(bytes.length));
    body.push(...bytes, ...Array.from({ length: (4 - (bytes.length % 4)) % 4 }, () => 0));
  }
  const file = [...header, ...body];
  file.splice(head + 8, 4, ...long((0xb1b0afba - checksum(file) + 2 ** 32) % 2 ** 32));
  return new Uint8Array(file);
}
