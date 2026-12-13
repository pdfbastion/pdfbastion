/**
 * `ocr`, second phase, on pdf-lib: write the words over the pictures of the pages, as invisible
 * text that can be selected, searched and copied.
 */
import {
  beginText,
  endText,
  PDFHexString,
  type PDFName,
  type PDFDocument,
  PDFNumber,
  PDFOperator,
  PDFOperatorNames,
  type PDFRef,
  PDFString,
  setCharacterSqueeze,
  setFontAndSize,
  setTextMatrix,
  setTextRenderingMode,
  TextRenderingMode,
} from '@cantoo/pdf-lib';
import type { OperationContext, OperationImplementation } from '@pdfbastion/core';
import { PageCanvas, type PdfLibDocument } from '@pdfbastion/core/internal/pdf-lib';

import {
  ADVANCE,
  ASCENT,
  DESCENT,
  glyphlessFont,
  GLYPHS,
  SPACE_ADVANCE,
} from './glyphless-font.ts';
import { takePages } from './ocr.ts';
import type { TextLine, TextWord } from './page-reader.ts';
import { visualOrder } from './visual-order.ts';

const SPACE = 0x20;

const FONT_NAME = 'PDFBastion-Glyphless';

/**
 * Least distance between two characters, as a share of their width. Readers drop a character drawn
 * again almost at the same place, which they take for fake bold.
 */
const CLOSEST = 0.3;

/** Maps every code to the character of the same number: codes are UTF-16 units. */
const TO_UNICODE = `/CIDInit /ProcSet findresource begin
12 dict begin
begincmap
/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def
/CMapName /Adobe-Identity-UCS def
/CMapType 2 def
1 begincodespacerange
<0000> <FFFF>
endcodespacerange
1 beginbfrange
<0000> <FFFF> <0000>
endbfrange
endcmap
CMapName currentdict /CMap defineresource pop
end
end`;

function embedFont({ context }: PDFDocument): PDFRef {
  const font = glyphlessFont();
  const descriptor = context.obj({
    Type: 'FontDescriptor',
    FontName: FONT_NAME,
    Flags: 5, // fixed pitch, symbolic
    FontBBox: [0, DESCENT, ADVANCE, ASCENT],
    ItalicAngle: 0,
    Ascent: ASCENT,
    Descent: DESCENT,
    CapHeight: ASCENT,
    StemV: 80,
    FontFile2: context.register(context.flateStream(font, { Length1: font.length })),
  });
  // Two bytes per code.
  const glyphs = new Uint8Array(2 * 0x10000).map((_, i) => (i % 2) * GLYPHS.character);
  glyphs[2 * SPACE + 1] = GLYPHS.space;
  const descendant = context.obj({
    Type: 'Font',
    Subtype: 'CIDFontType2',
    BaseFont: FONT_NAME,
    CIDSystemInfo: {
      Registry: PDFString.of('Adobe'),
      Ordering: PDFString.of('Identity'),
      Supplement: 0,
    },
    CIDToGIDMap: context.register(context.flateStream(glyphs)),
    DW: ADVANCE,
    W: [SPACE, [SPACE_ADVANCE]],
    FontDescriptor: context.register(descriptor),
  });
  return context.register(
    context.obj({
      Type: 'Font',
      Subtype: 'Type0',
      BaseFont: FONT_NAME,
      Encoding: 'Identity-H',
      DescendantFonts: [context.register(descendant)],
      ToUnicode: context.register(context.flateStream(TO_UNICODE)),
    }),
  );
}

function round(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

/** Code of a UTF-16 unit. */
function code(unit: string): PDFHexString {
  return PDFHexString.of(unit.charCodeAt(0).toString(16).padStart(4, '0').toUpperCase());
}

/** Neighboring words of a line, whose characters all get the same width. */
interface Piece {
  readonly words: TextWord[];
  charWidth: number;
}

/** Distance between the characters of a word, for the last one to end where the word does. */
function step(word: TextWord, charWidth: number): number {
  const { text, left, right } = word;
  return text.length < 2 ? charWidth : (right - left - charWidth) / (text.length - 1);
}

/**
 * Cuts a line into as few pieces as possible: one, unless a word is so much wider than the others
 * that their characters would pile up.
 */
function pieces(line: TextLine): Piece[] {
  const out: Piece[] = [];
  for (const word of line.words) {
    const own = (word.right - word.left) / word.text.length;
    const piece = out.at(-1);
    // All characters are as wide as the widest, and overlap in the other words: readers take a
    // gap between two characters for a space.
    const charWidth = Math.max(own, piece?.charWidth ?? 0);
    if (piece && [...piece.words, word].every((w) => step(w, charWidth) >= charWidth * CLOSEST)) {
      piece.words.push(word);
      piece.charWidth = charWidth;
    } else {
      out.push({ words: [word], charWidth: own });
    }
  }
  return out;
}

/**
 * Writes a line in one piece, when possible. Readers put separate pieces in order by their place
 * on the page, which fails on pages that are turned and on lines that lean.
 */
function lineOperators(
  line: TextLine,
  font: PDFName,
  canvas: PageCanvas,
  { context }: PDFDocument,
): PDFOperator[] {
  const size = Math.max(0.1, round(line.size));
  const angle = Math.atan(line.slope);
  const [cos, sin] = [round(Math.cos(angle)), round(Math.sin(angle))];
  const all = pieces(line);
  return [
    setFontAndSize(font, size),
    ...all.flatMap(({ words, charWidth }, i) => {
      const start = words[0]?.left ?? 0;
      const array = context.obj([]);
      let pen = start;
      const show = (unit: string, x: number): void => {
        // In 1/1000 of the font size, before the horizontal scale; positive moves back.
        const back = Math.round(((pen - x) / charWidth) * ADVANCE);
        if (back !== 0) array.push(PDFNumber.of(back));
        array.push(code(unit));
        pen += charWidth * (((unit === ' ' ? SPACE_ADVANCE : ADVANCE) - back) / ADVANCE);
      };
      words.forEach((word, j) => {
        const units = visualOrder(word.text).split('');
        units.forEach((unit, k) => {
          show(unit, word.left + step(word, charWidth) * k);
        });
        if (i < all.length - 1 || j < words.length - 1) show(' ', word.right);
      });
      return [
        setCharacterSqueeze(round((charWidth / ((ADVANCE / 1000) * size)) * 100)),
        setTextMatrix(
          cos,
          -sin,
          sin,
          cos,
          round(start),
          round(canvas.up(line.baseline + line.slope * start)),
        ),
        PDFOperator.of(PDFOperatorNames.ShowTextAdjusted, [array]),
      ];
    }),
  ];
}

/** @internal */
export const writeTextLayer: OperationImplementation = {
  run: (ctx, args) => {
    const { pdf } = (ctx as OperationContext<PdfLibDocument>).doc;
    let font: PDFRef | undefined;
    for (const { index, lines } of takePages(args as object)) {
      if (lines.length === 0) continue;
      font ??= embedFont(pdf);
      const page = pdf.getPage(index);
      const name = page.node.newFontDictionary('OCR', font);
      for (const turn of new Set(lines.map((line) => line.turn))) {
        const canvas = new PageCanvas(pdf, page, { turn });
        canvas.push(
          beginText(),
          setTextRenderingMode(TextRenderingMode.Invisible),
          ...lines
            .filter((line) => line.turn === turn)
            .flatMap((line) => lineOperators(line, name, canvas, pdf)),
          endText(),
        );
        canvas.finish();
      }
    }
    return Promise.resolve();
  },
};
