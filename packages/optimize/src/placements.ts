/**
 * Where images are drawn: follows the current transformation matrix (`q`, `Q`, `cm`) to each
 * `Do`, into form XObjects, and records the size each image is drawn at. `compress` uses it to
 * compute an image's effective resolution.
 */
import {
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
} from '@cantoo/pdf-lib';
import { pageContentBytes, scanContent, streamBytes } from '@pdfbastion/core/internal/pdf-lib';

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
    scanContent(content, ({ op, operands }) => {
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
    const content = pageContentBytes(page);
    if (content) run(content, page.node.Resources(), IDENTITY, 0, new Set());
  }
  return largest;
}
