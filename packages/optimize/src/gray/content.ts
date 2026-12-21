/**
 * Rewrites the colors of a content stream as gray levels. Everything else stays byte for byte.
 */
import { type PDFContext, type PDFDict, PDFObjectParser, type PDFObject } from '@cantoo/pdf-lib';
import {
  type ContentOperator,
  dictOf,
  name,
  type Operand,
  scanContent,
} from '@pdfbastion/core/internal/pdf-lib';

import { GRAY, graySpaceLike, readSpace, type Space, spaceOfSize } from './spaces.ts';

/** Color spaces of the current state; `undefined` when unknown (a damaged file). */
interface State {
  fill: Space | undefined;
  stroke: Space | undefined;
}

/** A gray level as content streams write it. */
export function level(gray: number): string {
  return String(Math.round(gray * 10_000) / 10_000);
}

const numeric = (operands: readonly Operand[]): number[] =>
  operands.filter((operand) => typeof operand === 'number');

const encoder = new TextEncoder();

/** Adds a color space to resources under a free name, and gives the name. */
function addSpace(context: PDFContext, resources: PDFDict, space: PDFObject): string {
  let spaces = dictOf(context, resources.get(name('ColorSpace')));
  if (!spaces) {
    spaces = context.obj({});
    resources.set(name('ColorSpace'), spaces);
  }
  let n = 1;
  while (spaces.has(name(`PBGray${n}`))) n++;
  spaces.set(name(`PBGray${n}`), space);
  return `PBGray${n}`;
}

/** Where the value of `/CS` is in the header of an inline image, relative to `bytes`. */
function inlineSpace(bytes: Uint8Array): { start: number; end: number } | undefined {
  const text = new TextDecoder('latin1').decode(bytes);
  // The header ends at `ID`; the keys come before it. Names in values cannot match: no value of an
  // inline image is named CS or ColorSpace.
  const header = /\sID\s/.exec(text);
  const key = /\/(?:ColorSpace|CS)(?=[\s/[])/.exec(header ? text.slice(0, header.index + 1) : text);
  if (!key) return undefined;
  let start = key.index + key[0].length;
  while (/\s/.test(text[start] ?? '')) start++;
  if (text[start] === '/') {
    const value = /^\/[^\s/[\]<>()]*/.exec(text.slice(start));
    return value ? { start, end: start + value[0].length } : undefined;
  }
  if (text[start] !== '[') return undefined;
  // The lookup table of an indexed space is a string, whose bytes may look like anything.
  for (let i = start, depth = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '(') {
      for (let inner = 0; i < text.length; i++) {
        if (text[i] === '\\') i++;
        else if (text[i] === '(') inner++;
        else if (text[i] === ')' && --inner === 0) break;
      }
    } else if (c === '[') depth++;
    else if (c === ']' && --depth === 0) return { start, end: i + 1 };
  }
  return undefined;
}

/**
 * The stream with its colors in gray, or `undefined` when it has none. May add color spaces to
 * `resources`. `onUnknown` is called for a color that could not be read, and was left as is.
 */
export function grayContent(
  context: PDFContext,
  bytes: Uint8Array,
  resources: PDFDict | undefined,
  onUnknown: () => void,
): Uint8Array | undefined {
  const edits: { start: number; end: number; text: string }[] = [];
  const stack: State[] = [];
  let state: State = { fill: GRAY, stroke: GRAY };
  const patterns = new Map<Space, string>();
  const replace = (operator: ContentOperator, text: string): void => {
    edits.push({ start: operator.start, end: operator.end, text });
  };

  const choose = (operator: ContentOperator, key: 'fill' | 'stroke'): void => {
    const target = operator.operands.at(-1);
    if (!target || typeof target !== 'object') return;
    const space = readSpace(context, name(target.name), resources);
    state[key] = space;
    if (!space) {
      onUnknown();
      return;
    }
    if (space.kind === 'gray') return;
    if (space.kind === 'pattern') {
      if (!space.under || space.under.kind === 'gray' || !resources) return;
      let known = patterns.get(space);
      if (known === undefined) {
        known = addSpace(context, resources, context.obj([name('Pattern'), name('DeviceGray')]));
        patterns.set(space, known);
      }
      replace(operator, `/${known} ${operator.op}`);
      return;
    }
    replace(operator, `${level(space.gray(space.initial))} ${key === 'fill' ? 'g' : 'G'}`);
  };

  const color = (operator: ContentOperator, key: 'fill' | 'stroke'): void => {
    const values = numeric(operator.operands);
    const last = operator.operands.at(-1);
    let space = state[key];
    if (space?.kind === 'pattern') {
      const under = space.under;
      if (!under || under.kind === 'gray' || values.length === 0) return;
      const target = last && typeof last === 'object' ? last.name : undefined;
      if (target === undefined) return;
      replace(operator, `${level(under.gray(values))} ${rawName(target)} ${operator.op}`);
      return;
    }
    // A form XObject may count on the color space of the page that draws it.
    if (space?.kind === 'gray' && values.length !== 1) space = spaceOfSize(values.length);
    if (!space || values.length < space.size) {
      if (space) onUnknown();
      return;
    }
    if (space.kind === 'gray') return;
    replace(operator, `${level(space.gray(values))} ${key === 'fill' ? 'g' : 'G'}`);
  };

  scanContent(bytes, (operator) => {
    const { op, operands } = operator;
    switch (op) {
      case 'q':
        stack.push({ ...state });
        break;
      case 'Q':
        state = stack.pop() ?? state;
        break;
      case 'g':
        state.fill = GRAY;
        break;
      case 'G':
        state.stroke = GRAY;
        break;
      case 'rg':
      case 'RG':
      case 'k':
      case 'K': {
        const space = spaceOfSize(op === 'rg' || op === 'RG' ? 3 : 4);
        const fill = op === 'rg' || op === 'k';
        state[fill ? 'fill' : 'stroke'] = GRAY;
        if (space) replace(operator, `${level(space.gray(numeric(operands)))} ${fill ? 'g' : 'G'}`);
        break;
      }
      case 'cs':
        choose(operator, 'fill');
        break;
      case 'CS':
        choose(operator, 'stroke');
        break;
      case 'sc':
      case 'scn':
        color(operator, 'fill');
        break;
      case 'SC':
      case 'SCN':
        color(operator, 'stroke');
        break;
      case 'BI': {
        const slice = bytes.subarray(operator.start, operator.end);
        const place = inlineSpace(slice);
        if (!place) break;
        const own = resources ?? context.obj({});
        let value: PDFObject;
        try {
          value = PDFObjectParser.forBytes(
            slice.slice(place.start, place.end),
            context,
          ).parseObject();
        } catch {
          onUnknown();
          break;
        }
        const space = readSpace(context, value, own);
        if (space?.kind === 'gray') break;
        const gray = space && resources ? graySpaceLike(context, space, value) : undefined;
        if (!gray || !resources) {
          onUnknown();
          break;
        }
        edits.push({
          start: operator.start + place.start,
          end: operator.start + place.end,
          text: `/${addSpace(context, resources, gray)}`,
        });
        break;
      }
      default:
    }
  });
  return edits.length === 0 ? undefined : applyEdits(bytes, edits);
}

/** A name as written in a content stream. */
function rawName(value: string): string {
  return `/${[...value]
    .map((c) =>
      /[A-Za-z0-9_.+*-]/.test(c)
        ? c
        : `#${(c.codePointAt(0) ?? 0).toString(16).padStart(2, '0').slice(-2)}`,
    )
    .join('')}`;
}

function applyEdits(
  bytes: Uint8Array,
  edits: readonly { start: number; end: number; text: string }[],
): Uint8Array {
  const parts: Uint8Array[] = [];
  let at = 0;
  for (const { start, end, text } of edits) {
    // The spaces keep the new operator apart from its neighbors.
    parts.push(bytes.subarray(at, start), encoder.encode(` ${text} `));
    at = end;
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
