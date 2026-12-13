/**
 * Reads Tesseract's hOCR output: the words with their boxes, and the baseline and text size of
 * each line, which no other output of the engine gives.
 */

/** A word, in pixels of the image read. @internal */
export interface HocrWord {
  readonly text: string;
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  /** 0 to 1. */
  readonly confidence: number;
}

/** A line of words, in reading order. @internal */
export interface HocrLine {
  readonly words: readonly HocrWord[];
  /** The baseline is `y = baseline + slope * x`. */
  readonly baseline: number;
  readonly slope: number;
  /** Height of the text, from the top of the tall letters to the bottom of the descenders. */
  readonly size: number;
  /** The part of `size` below the baseline. */
  readonly descent: number;
  /**
   * Degrees clockwise to turn the picture by for the line to be upright. When not 0, the engine
   * gives no baseline: `baseline` and `slope` are 0.
   */
  readonly angle: 0 | 90 | 180 | 270;
}

const ENTITIES: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
};

function unescape(text: string): string {
  return text.replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (all, dec, hex, name) => {
    if (dec) return String.fromCodePoint(Number(dec));
    if (hex) return String.fromCodePoint(Number.parseInt(String(hex), 16));
    return ENTITIES[String(name)] ?? String(all);
  });
}

/** The numbers after `key` in an hOCR title; none when the key is missing. */
function numbers(title: string, key: string): number[] {
  const found = new RegExp(`(?:^|;)\\s*${key} ([^;]*)`).exec(title)?.[1] ?? '';
  return found.split(/\s+/).filter(Boolean).map(Number);
}

/** Opening tags of lines, and whole words, in document order. */
const ITEM =
  /<span class='ocr_\w+'[^>]*? title=(["'])(?<line>.*?)\1[^>]*>|<span class='ocrx_word'[^>]*? title=(["'])(?<word>.*?)\3[^>]*>(?<content>.*?)<\/span>/gs;

/** @internal */
export function parseHocr(hocr: string): HocrLine[] {
  const lines: (Omit<HocrLine, 'words'> & { words: HocrWord[] })[] = [];
  for (const match of hocr.matchAll(ITEM)) {
    const { line, word, content } = (match.groups ?? {}) as Partial<
      Record<'line' | 'word' | 'content', string>
    >;
    const title = line ?? word ?? '';
    const [left = 0, top = 0, right = 0, bottom = 0] = numbers(title, 'bbox');
    if (line !== undefined) {
      const [slope = 0, offset = 0] = numbers(title, 'baseline');
      const [size = 0] = numbers(title, 'x_size');
      const [descent = 0] = numbers(title, 'x_descenders');
      const [angle = 0] = numbers(title, 'textangle');
      const upright = angle !== 90 && angle !== 180 && angle !== 270;
      lines.push({
        words: [],
        baseline: upright ? bottom + offset - slope * left : 0,
        slope: upright ? slope : 0,
        size: size > 0 ? size : bottom - top,
        descent,
        angle: upright ? 0 : angle,
      });
      continue;
    }
    const text = unescape((content ?? '').replace(/<[^>]*>/g, '')).trim();
    if (text === '' || right <= left || bottom <= top) continue;
    const [confidence = 0] = numbers(title, 'x_wconf');
    lines.at(-1)?.words.push({ text, left, top, right, bottom, confidence: confidence / 100 });
  }
  return lines.filter((line) => line.words.length > 0);
}
