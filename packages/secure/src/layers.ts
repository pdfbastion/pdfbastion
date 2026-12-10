/**
 * Hidden layers (optional content, ISO 32000-1 §8.11): which content is hidden in the default
 * view, and how to cut it out of content streams without changing what stays visible.
 */
import {
  PDFArray,
  type PDFContext,
  type PDFDict,
  type PDFDocument,
  PDFName,
  type PDFObject,
  type PDFRef,
  type PDFStream,
} from '@cantoo/pdf-lib';
import {
  arrayOf,
  type ContentOperator,
  dictOf,
  name,
  nameOf,
  resolve,
  scanContent,
} from '@pdfbastion/core/internal/pdf-lib';

/** Says whether an `/OC` value (a layer or a membership dictionary) is hidden. */
export type HiddenTest = (oc: PDFObject | undefined) => boolean;

/**
 * Reads the default configuration (`/OCProperties /D`). `undefined` when the document has no
 * layers.
 */
export function hiddenLayerTest(pdf: PDFDocument): HiddenTest | undefined {
  const context = pdf.context;
  const properties = dictOf(context, pdf.catalog.get(name('OCProperties')));
  if (!properties) return undefined;
  const config = dictOf(context, properties.get(name('D')));
  const set = (key: string): Set<PDFDict> => {
    const out = new Set<PDFDict>();
    const array = arrayOf(context, config?.get(name(key)));
    for (let i = 0; i < (array?.size() ?? 0); i++) {
      const layer = dictOf(context, array?.get(i));
      if (layer) out.add(layer);
    }
    return out;
  };
  const baseOff = nameOf(context, config?.get(name('BaseState'))) === 'OFF';
  const on = set('ON');
  const off = set('OFF');
  const layerVisible = (layer: PDFDict): boolean => (baseOff ? on.has(layer) : !off.has(layer));

  /** A visibility expression: `[/And …]`, `[/Or …]`, `[/Not x]`, operands layers or expressions. */
  const expression = (value: PDFObject | undefined, depth: number): boolean => {
    const array = arrayOf(context, value);
    if (!array) {
      const layer = dictOf(context, value);
      return layer ? layerVisible(layer) : true;
    }
    if (depth > 32) return true;
    const operator = nameOf(context, array.get(0));
    const operands: boolean[] = [];
    for (let i = 1; i < array.size(); i++) operands.push(expression(array.get(i), depth + 1));
    if (operator === 'Not') return !(operands[0] ?? false);
    if (operator === 'Or') return operands.some(Boolean);
    return operands.every(Boolean);
  };

  const visible = (oc: PDFObject | undefined): boolean => {
    const dict = dictOf(context, oc);
    if (!dict) return true;
    if (nameOf(context, dict.get(name('Type'))) !== 'OCMD') return layerVisible(dict);
    const ve = dict.get(name('VE'));
    if (ve !== undefined) return expression(ve, 0);
    const raw = resolve(context, dict.get(name('OCGs')));
    const layers: PDFDict[] = [];
    if (raw instanceof PDFArray) {
      for (let i = 0; i < raw.size(); i++) {
        const layer = dictOf(context, raw.get(i));
        if (layer) layers.push(layer);
      }
    } else {
      const layer = dictOf(context, raw);
      if (layer) layers.push(layer);
    }
    if (layers.length === 0) return true;
    const states = layers.map(layerVisible);
    switch (nameOf(context, dict.get(name('P')))) {
      case 'AllOn':
        return states.every(Boolean);
      case 'AnyOff':
        return states.some((s) => !s);
      case 'AllOff':
        return states.every((s) => !s);
      default:
        return states.some(Boolean);
    }
  };
  return (oc) => !visible(oc);
}

/** A byte range to cut, replaced by `replace` when given. */
interface Cut {
  readonly start: number;
  readonly end: number;
  readonly replace?: string;
}

const PATH_CONSTRUCTION = new Set(['m', 'l', 'c', 'v', 'y', 'h', 're']);
const PATH_PAINTING = new Set(['S', 's', 'f', 'F', 'f*', 'B', 'B*', 'b', 'b*', 'n']);
const CLIPPING = new Set(['W', 'W*']);
/** Operators that only paint: dropped inside hidden content. */
const PAINTING = new Set(['Tj', 'TJ', 'sh', 'BI', 'Do']);

/** The resources a content stream names its XObjects and property lists in. */
export interface ContentResources {
  readonly xObject: (key: string) => PDFObject | undefined;
  readonly property: (key: string) => PDFObject | undefined;
}

export function resourcesOf(context: PDFContext, resources: PDFDict | undefined): ContentResources {
  const lookup =
    (category: string) =>
    (key: string): PDFObject | undefined =>
      dictOf(context, resources?.get(name(category)))?.get(PDFName.of(key));
  return { xObject: lookup('XObject'), property: lookup('Properties') };
}

/**
 * Cuts hidden content out of a content stream. Inside a hidden marked-content section, painting
 * operators are dropped (text, paths, images, shadings, XObjects); operators that change the
 * graphics or text state stay, so the visible content after the section is drawn exactly as
 * before. A path used as a clip keeps its clip and loses its paint (`n`).
 *
 * `onXObject` gets each XObject still drawn, to clean form XObjects in turn. Returns the new
 * bytes, or `undefined` when nothing was hidden.
 */
export function cutHiddenContent(
  bytes: Uint8Array,
  context: PDFContext,
  resources: ContentResources,
  hidden: HiddenTest,
  onXObject: (ref: PDFObject) => void,
): Uint8Array | undefined {
  const cuts: Cut[] = [];
  const stack: boolean[] = [];
  let inHidden = false;
  let path: ContentOperator[] = [];
  let clip = false;
  const xObjectHidden = (value: PDFObject | undefined): boolean =>
    hidden(dictOf(context, value)?.get(name('OC')));

  scanContent(bytes, (operator) => {
    const { op, operands } = operator;
    if (op === 'BDC' || op === 'BMC') {
      stack.push(inHidden);
      const tag = operands[0];
      const list = operands[1];
      if (
        op === 'BDC' &&
        tag !== null &&
        typeof tag === 'object' &&
        tag.name === 'OC' &&
        list !== null &&
        typeof list === 'object'
      ) {
        inHidden ||= hidden(resources.property(list.name));
      }
      return;
    }
    if (op === 'EMC') {
      inHidden = stack.pop() ?? false;
      return;
    }
    if (op === 'Do') {
      const key = operands.at(-1);
      const ref = key !== null && typeof key === 'object' ? resources.xObject(key.name) : undefined;
      if (inHidden || xObjectHidden(ref)) cuts.push(operator);
      else if (ref !== undefined) onXObject(ref);
      return;
    }
    if (!inHidden) {
      path = [];
      clip = false;
      return;
    }
    if (PATH_CONSTRUCTION.has(op)) {
      path.push(operator);
    } else if (CLIPPING.has(op)) {
      clip = true;
    } else if (PATH_PAINTING.has(op)) {
      if (clip) {
        if (op !== 'n') cuts.push({ start: operator.start, end: operator.end, replace: 'n' });
      } else {
        cuts.push(...path, operator);
      }
      path = [];
      clip = false;
    } else if (PAINTING.has(op)) {
      cuts.push(operator);
    } else if (op === "'") {
      // Move to the next line and show text: keep the move.
      cuts.push({ start: operator.start, end: operator.end, replace: 'T*' });
    } else if (op === '"') {
      // Set word and character spacing, move to the next line, show text: keep all but the text.
      const [aw, ac] = operands;
      const spacing = typeof aw === 'number' && typeof ac === 'number' ? `${aw} Tw ${ac} Tc ` : '';
      cuts.push({ start: operator.start, end: operator.end, replace: `${spacing}T*` });
    }
  });
  if (cuts.length === 0) return undefined;
  return applyCuts(bytes, cuts);
}

function applyCuts(bytes: Uint8Array, cuts: readonly Cut[]): Uint8Array {
  const sorted = [...cuts].sort((a, b) => a.start - b.start);
  const encoder = new TextEncoder();
  const parts: Uint8Array[] = [];
  let at = 0;
  for (const cut of sorted) {
    if (cut.start < at) continue;
    parts.push(bytes.subarray(at, cut.start));
    parts.push(encoder.encode(cut.replace === undefined ? ' ' : ` ${cut.replace} `));
    at = cut.end;
  }
  parts.push(bytes.subarray(at));
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

/** Replaces a stream object's content with `bytes` (Flate), keeping its other entries. */
export function replaceStream(
  context: PDFContext,
  ref: PDFRef,
  original: PDFStream,
  bytes: Uint8Array,
): void {
  const stream = context.flateStream(bytes);
  for (const [key, value] of original.dict.entries()) {
    const k = key.asString();
    if (k === '/Filter' || k === '/DecodeParms' || k === '/Length' || k === '/DL') continue;
    stream.dict.set(key, value);
  }
  context.assign(ref, stream);
}
