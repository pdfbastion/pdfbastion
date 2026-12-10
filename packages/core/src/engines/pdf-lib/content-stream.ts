/**
 * A content-stream reader (ISO 32000-1 §7.8.2): operators with their operands and byte ranges.
 * Used to measure where images are drawn (`compress`) and to cut hidden layers out of pages
 * (`sanitize`). It reads; callers rewrite by cutting byte ranges.
 */
import {
  decodePDFRawStream,
  PDFContentStream,
  type PDFPage,
  PDFArray,
  PDFRawStream,
  type PDFStream,
} from '@cantoo/pdf-lib';

/** A number, a name (`{ name }`, `#xx` escapes decoded) or another operand (`null`). @internal */
export type Operand = number | { readonly name: string } | null;

/** An operator, its operands, and the bytes `[start, end)` they span. @internal */
export interface ContentOperator {
  readonly op: string;
  readonly operands: readonly Operand[];
  readonly start: number;
  readonly end: number;
}

// Character classes of PDF syntax (ISO 32000-1 §7.2.2).
const WHITE = new Set([0x00, 0x09, 0x0a, 0x0c, 0x0d, 0x20]);
const DELIMITERS = new Set([0x28, 0x29, 0x3c, 0x3e, 0x5b, 0x5d, 0x7b, 0x7d, 0x2f, 0x25]);
const NUMBER = /^[+-]?(\d+\.?\d*|\.\d+)$/;

function isWhite(c: number | undefined): boolean {
  return c !== undefined && WHITE.has(c);
}

/** End of an inline image (`BI … ID data EI`) whose `BI` ends at `from`. */
function inlineImageEnd(bytes: Uint8Array, from: number): number {
  let i = from;
  for (; i + 2 < bytes.length; i++) {
    if (
      bytes[i] === 0x49 &&
      bytes[i + 1] === 0x44 &&
      isWhite(bytes[i + 2]) &&
      isWhite(bytes[i - 1])
    ) {
      i += 3;
      break;
    }
  }
  for (; i + 1 < bytes.length; i++) {
    if (
      bytes[i] === 0x45 &&
      bytes[i + 1] === 0x49 &&
      isWhite(bytes[i - 1]) &&
      (i + 2 >= bytes.length || isWhite(bytes[i + 2]) || DELIMITERS.has(bytes[i + 2] ?? 0))
    ) {
      return i + 2;
    }
  }
  return bytes.length;
}

/**
 * Calls `onOperator` for each operator, in order. Strings, arrays and dictionaries count as one
 * `null` operand; comments are skipped; an inline image is reported as one `BI` operator spanning
 * up to its `EI`.
 *
 * @internal
 */
export function scanContent(
  bytes: Uint8Array,
  onOperator: (operator: ContentOperator) => void,
): void {
  const length = bytes.length;
  let operands: Operand[] = [];
  /** Where the current operator's first operand starts. */
  let first = -1;
  let nesting = 0;
  let i = 0;
  const mark = (at: number): void => {
    if (first < 0) first = at;
  };
  const push = (operand: Operand): void => {
    if (nesting === 0) operands.push(operand);
  };
  const regular = (c: number | undefined): boolean =>
    c !== undefined && !WHITE.has(c) && !DELIMITERS.has(c);
  const token = (): string => {
    const start = i;
    while (regular(bytes[i])) i++;
    return String.fromCharCode(...bytes.subarray(start, i));
  };
  while (i < length) {
    const c = bytes[i] ?? 0;
    if (WHITE.has(c)) {
      i++;
    } else if (c === 0x25) {
      while (i < length && bytes[i] !== 0x0a && bytes[i] !== 0x0d) i++;
    } else if (c === 0x28) {
      mark(i);
      let depth = 0;
      for (; i < length; i++) {
        const d = bytes[i];
        if (d === 0x5c) i++;
        else if (d === 0x28) depth++;
        else if (d === 0x29 && --depth === 0) {
          i++;
          break;
        }
      }
      push(null);
    } else if (c === 0x3c && bytes[i + 1] === 0x3c) {
      mark(i);
      i += 2;
      nesting++;
    } else if (c === 0x3e && bytes[i + 1] === 0x3e) {
      i += 2;
      nesting = Math.max(0, nesting - 1);
      push(null);
    } else if (c === 0x3c) {
      mark(i);
      while (i < length && bytes[i] !== 0x3e) i++;
      i++;
      push(null);
    } else if (c === 0x5b) {
      mark(i);
      i++;
      nesting++;
    } else if (c === 0x5d) {
      i++;
      nesting = Math.max(0, nesting - 1);
      push(null);
    } else if (c === 0x2f) {
      mark(i);
      i++;
      const raw = token().replace(/#([0-9a-f]{2})/gi, (_, hex: string) =>
        String.fromCharCode(Number.parseInt(hex, 16)),
      );
      push({ name: raw });
    } else if (DELIMITERS.has(c)) {
      i++; // stray delimiter
    } else {
      const start = i;
      const word = token();
      if (nesting > 0) continue;
      if (NUMBER.test(word)) {
        mark(start);
        operands.push(Number(word));
        continue;
      }
      const end = word === 'BI' ? inlineImageEnd(bytes, i) : i;
      onOperator({ op: word, operands, start: first < 0 ? start : first, end });
      i = end;
      operands = [];
      first = -1;
    }
  }
}

/** Decoded bytes of a content stream; `undefined` when it cannot be decoded. @internal */
export function streamBytes(stream: PDFStream): Uint8Array | undefined {
  try {
    if (stream instanceof PDFRawStream) return decodePDFRawStream(stream).decode();
    if (stream instanceof PDFContentStream) return stream.getUnencodedContents();
    return stream.getContents();
  } catch {
    return undefined;
  }
}

/** A page's content streams, in drawing order. @internal */
export function pageStreams(page: PDFPage): PDFStream[] {
  const contents = page.node.Contents();
  if (!contents) return [];
  if (!(contents instanceof PDFArray)) return [contents];
  const streams: PDFStream[] = [];
  for (let i = 0; i < contents.size(); i++) {
    const stream = contents.lookup(i);
    if (stream instanceof PDFRawStream || stream instanceof PDFContentStream) streams.push(stream);
  }
  return streams;
}

/**
 * A page's content as one stream: its pieces are one stream cut anywhere between tokens, so they
 * are joined with a line break. `undefined` when a piece cannot be decoded.
 *
 * @internal
 */
export function pageContentBytes(page: PDFPage): Uint8Array | undefined {
  const parts: Uint8Array[] = [];
  for (const stream of pageStreams(page)) {
    const part = streamBytes(stream);
    if (!part) return undefined;
    parts.push(part);
  }
  const joined = new Uint8Array(parts.reduce((sum, part) => sum + part.length + 1, 0));
  let offset = 0;
  for (const part of parts) {
    joined.set(part, offset);
    joined[offset + part.length] = 0x0a;
    offset += part.length + 1;
  }
  return joined;
}
