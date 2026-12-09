/**
 * Where images are drawn: a small content-stream reader that follows the current transformation
 * matrix (`q`, `Q`, `cm`) to each `Do`, into form XObjects, and records the size each image is
 * drawn at. `compress` uses it to compute an image's effective resolution.
 */
import {
  decodePDFRawStream,
  PDFArray,
  PDFContentStream,
  type PDFContext,
  PDFDict,
  type PDFDocument,
  PDFName,
  PDFNumber,
  type PDFObject,
  PDFRawStream,
  PDFRef,
  type PDFStream,
} from '@cantoo/pdf-lib';

type Matrix = readonly [number, number, number, number, number, number];

const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];
/** Nested form XObjects followed at most. */
const MAX_DEPTH = 12;

/** `m` then `n`: the matrix of drawing in `m`'s space inside `n`'s. */
function multiply(m: Matrix, n: Matrix): Matrix {
  return [
    m[0] * n[0] + m[1] * n[2],
    m[0] * n[1] + m[1] * n[3],
    m[2] * n[0] + m[3] * n[2],
    m[2] * n[1] + m[3] * n[3],
    m[4] * n[0] + m[5] * n[2] + n[4],
    m[4] * n[1] + m[5] * n[3] + n[5],
  ];
}

// Character classes of PDF syntax (ISO 32000-1 §7.2.2).
const WHITE = new Set([0x00, 0x09, 0x0a, 0x0c, 0x0d, 0x20]);
const DELIMITERS = new Set([0x28, 0x29, 0x3c, 0x3e, 0x5b, 0x5d, 0x7b, 0x7d, 0x2f, 0x25]);

type Operand = number | { readonly name: string } | null;

/**
 * Calls `onOperator` with each operator and its operands (numbers and names; other operands are
 * `null`). Strings, arrays, dictionaries and inline images are skipped.
 */
function scan(bytes: Uint8Array, onOperator: (op: string, operands: Operand[]) => void): void {
  const length = bytes.length;
  let operands: Operand[] = [];
  let i = 0;
  const skipString = (): void => {
    let depth = 0;
    for (; i < length; i++) {
      const c = bytes[i];
      if (c === 0x5c) i++;
      else if (c === 0x28) depth++;
      else if (c === 0x29 && --depth === 0) {
        i++;
        return;
      }
    }
  };
  const regular = (c: number | undefined): boolean =>
    c !== undefined && !WHITE.has(c) && !DELIMITERS.has(c);
  const token = (): string => {
    const start = i;
    while (regular(bytes[i])) i++;
    return String.fromCharCode(...bytes.subarray(start, i));
  };
  // Arrays and dictionaries can nest: they count as one operand once closed.
  let nesting = 0;
  while (i < length) {
    const c = bytes[i] ?? 0;
    if (WHITE.has(c)) {
      i++;
    } else if (c === 0x25) {
      while (i < length && bytes[i] !== 0x0a && bytes[i] !== 0x0d) i++;
    } else if (c === 0x28) {
      skipString();
      if (nesting === 0) operands.push(null);
    } else if (c === 0x3c && bytes[i + 1] === 0x3c) {
      i += 2;
      nesting++;
    } else if (c === 0x3e && bytes[i + 1] === 0x3e) {
      i += 2;
      nesting = Math.max(0, nesting - 1);
      if (nesting === 0) operands.push(null);
    } else if (c === 0x3c) {
      while (i < length && bytes[i] !== 0x3e) i++;
      i++;
      if (nesting === 0) operands.push(null);
    } else if (c === 0x5b) {
      i++;
      nesting++;
    } else if (c === 0x5d) {
      i++;
      nesting = Math.max(0, nesting - 1);
      if (nesting === 0) operands.push(null);
    } else if (c === 0x2f) {
      i++;
      const raw = token().replace(/#([0-9a-f]{2})/gi, (_, hex: string) =>
        String.fromCharCode(Number.parseInt(hex, 16)),
      );
      if (nesting === 0) operands.push({ name: raw });
    } else if (DELIMITERS.has(c)) {
      i++; // stray delimiter: ignore
    } else {
      const word = token();
      if (nesting > 0) continue;
      const number = Number(word);
      if (word !== '' && !Number.isNaN(number) && /^[+-]?(\d+\.?\d*|\.\d+)$/.test(word)) {
        operands.push(number);
        continue;
      }
      if (word === 'BI') {
        // Inline image: its data runs from `ID` to the `EI` that stands alone.
        const end = findInlineImageEnd(bytes, i);
        i = end;
        operands = [];
        continue;
      }
      onOperator(word, operands);
      operands = [];
    }
  }
}

function findInlineImageEnd(bytes: Uint8Array, from: number): number {
  let i = from;
  // Find "ID" followed by one white-space byte.
  for (; i + 2 < bytes.length; i++) {
    if (
      bytes[i] === 0x49 &&
      bytes[i + 1] === 0x44 &&
      WHITE.has(bytes[i + 2] ?? 0) &&
      (i === 0 || WHITE.has(bytes[i - 1] ?? 0))
    ) {
      i += 3;
      break;
    }
  }
  for (; i + 1 < bytes.length; i++) {
    if (
      bytes[i] === 0x45 &&
      bytes[i + 1] === 0x49 &&
      WHITE.has(bytes[i - 1] ?? 0) &&
      (i + 2 >= bytes.length || WHITE.has(bytes[i + 2] ?? 0))
    ) {
      return i + 2;
    }
  }
  return bytes.length;
}

/** Decoded bytes of a content stream; `undefined` when it cannot be decoded. */
function streamBytes(stream: PDFStream): Uint8Array | undefined {
  try {
    if (stream instanceof PDFRawStream) return decodePDFRawStream(stream).decode();
    if (stream instanceof PDFContentStream) return stream.getUnencodedContents();
    return stream.getContents();
  } catch {
    return undefined;
  }
}

function lookupDict(context: PDFContext, value: PDFObject | undefined): PDFDict | undefined {
  const resolved = value instanceof PDFRef ? context.lookup(value) : value;
  if (resolved instanceof PDFDict) return resolved;
  if (resolved && 'dict' in resolved && resolved.dict instanceof PDFDict) return resolved.dict;
  return undefined;
}

function numbers(context: PDFContext, value: PDFObject | undefined): number[] | undefined {
  const resolved = value instanceof PDFRef ? context.lookup(value) : value;
  if (!(resolved instanceof PDFArray)) return undefined;
  const out: number[] = [];
  for (let i = 0; i < resolved.size(); i++) {
    const item = resolved.lookup(i);
    if (!(item instanceof PDFNumber)) return undefined;
    out.push(item.asNumber());
  }
  return out;
}

/**
 * The largest size, in points, each image is drawn at on the pages (width and height of its unit
 * square under the transformation), keyed by its object reference (`"12 0 R"`). Images drawn
 * only elsewhere (patterns, annotation appearances) are not listed.
 */
export function imagePlacements(pdf: PDFDocument): Map<string, { width: number; height: number }> {
  const context = pdf.context;
  const largest = new Map<string, { width: number; height: number }>();
  const run = (
    content: Uint8Array,
    resources: PDFDict | undefined,
    start: Matrix,
    depth: number,
    forms: Set<string>,
  ): void => {
    const stack: Matrix[] = [];
    let ctm = start;
    const xobjects = lookupDict(context, resources?.get(PDFName.of('XObject')));
    scan(content, (op, operands) => {
      if (op === 'q') stack.push(ctm);
      else if (op === 'Q') ctm = stack.pop() ?? ctm;
      else if (op === 'cm' && operands.length >= 6) {
        const m = operands.slice(-6);
        if (m.every((value) => typeof value === 'number'))
          ctm = multiply(m as unknown as Matrix, ctm);
      } else if (op === 'Do') {
        const target = operands.at(-1);
        if (!target || typeof target !== 'object' || !xobjects) return;
        const ref = xobjects.get(PDFName.of(target.name));
        if (!(ref instanceof PDFRef)) return;
        const object = context.lookup(ref);
        if (!(object instanceof PDFRawStream || object instanceof PDFContentStream)) return;
        const subtype = object.dict.get(PDFName.of('Subtype'));
        const key = ref.toString();
        if (subtype === PDFName.of('Image')) {
          const width = Math.hypot(ctm[0], ctm[1]);
          const height = Math.hypot(ctm[2], ctm[3]);
          const known = largest.get(key);
          largest.set(key, {
            width: known ? Math.max(known.width, width) : width,
            height: known ? Math.max(known.height, height) : height,
          });
        } else if (subtype === PDFName.of('Form') && depth < MAX_DEPTH && !forms.has(key)) {
          const bytes = streamBytes(object);
          if (!bytes) return;
          const matrix = numbers(context, object.dict.get(PDFName.of('Matrix')));
          const formMatrix = matrix?.length === 6 ? (matrix as unknown as Matrix) : IDENTITY;
          const own = lookupDict(context, object.dict.get(PDFName.of('Resources')));
          forms.add(key);
          run(bytes, own ?? resources, multiply(formMatrix, ctm), depth + 1, forms);
          forms.delete(key);
        }
      }
    });
  };
  for (const page of pdf.getPages()) {
    const contents = page.node.Contents();
    const streams: PDFStream[] = [];
    if (contents instanceof PDFArray) {
      for (let i = 0; i < contents.size(); i++) {
        const stream = contents.lookup(i);
        if (stream instanceof PDFRawStream || stream instanceof PDFContentStream)
          streams.push(stream);
      }
    } else if (contents) {
      streams.push(contents);
    }
    // A page's content streams are one stream cut in pieces: join them.
    const parts = streams.map(streamBytes).filter((part) => part !== undefined);
    const joined = new Uint8Array(parts.reduce((sum, part) => sum + part.length + 1, 0));
    let offset = 0;
    for (const part of parts) {
      joined.set(part, offset);
      joined[offset + part.length] = 0x0a;
      offset += part.length + 1;
    }
    run(joined, page.node.Resources(), IDENTITY, 0, new Set());
  }
  return largest;
}
