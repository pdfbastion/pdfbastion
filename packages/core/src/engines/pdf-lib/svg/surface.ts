/**
 * A content stream being written, with the resources it names: the page of an SVG drawing, or one
 * of the forms, masks and patterns it is made of.
 */
import { type PDFDict, type PDFDocument, PDFName, type PDFRef } from '@cantoo/pdf-lib';

import { multiply, type Matrix } from '../draw.ts';
import { type Bounds, IDENTITY, type Segment } from './path.ts';

/** A number as content streams write them: never with an exponent. @internal */
export function num(value: number, digits = 4): string {
  if (!Number.isFinite(value)) return '0';
  const text = Math.min(1e9, Math.max(-1e9, value)).toFixed(digits);
  const short = text.replace(/\.?0+$/, '');
  return short === '-0' || short === '' ? '0' : short;
}

/** @internal */
export const matrixText = (m: Matrix): string =>
  m.map((value, i) => num(value, i < 4 ? 8 : 5)).join(' ');

/** @internal */
export const rectText = ({ x, y, width, height }: Bounds): string =>
  `${num(x)} ${num(y)} ${num(width)} ${num(height)} re`;

/** @internal */
export function pathText(segments: readonly Segment[]): string {
  return segments
    .map(([kind, ...values]) =>
      kind === 'Z'
        ? 'h'
        : `${values.map((value) => num(value)).join(' ')} ${kind === 'M' ? 'm' : kind === 'L' ? 'l' : 'c'}`,
    )
    .join('\n');
}

type Kind = 'ExtGState' | 'Font' | 'Pattern' | 'Shading' | 'XObject';

const PREFIX: Readonly<Record<Kind, string>> = {
  ExtGState: 'GS',
  Font: 'F',
  Pattern: 'P',
  Shading: 'Sh',
  XObject: 'X',
};

/** @internal */
export class Surface {
  readonly pdf: PDFDocument;
  /** From the coordinates in use to those the stream starts with. */
  matrix: Matrix = IDENTITY;
  readonly #saved: Matrix[] = [];
  readonly #lines: string[] = [];
  readonly #names = new Map<string, string>();
  readonly #resources = new Map<Kind, Record<string, PDFRef>>();

  constructor(pdf: PDFDocument) {
    this.pdf = pdf;
  }

  push(...lines: readonly string[]): void {
    this.#lines.push(...lines);
  }

  save(): void {
    this.#saved.push(this.matrix);
    this.push('q');
  }

  restore(): void {
    this.matrix = this.#saved.pop() ?? IDENTITY;
    this.push('Q');
  }

  transform(m: Matrix): void {
    if (m.every((value, i) => value === IDENTITY[i])) return;
    this.matrix = multiply(m, this.matrix);
    this.push(`${matrixText(m)} cm`);
  }

  /** The name to write for a resource. */
  name(kind: Kind, ref: PDFRef): string {
    const id = `${kind} ${ref.tag}`;
    let name = this.#names.get(id);
    if (name === undefined) {
      const dict = this.#resources.get(kind) ?? {};
      this.#resources.set(kind, dict);
      name = `${PREFIX[kind]}${Object.keys(dict).length + 1}`;
      dict[name] = ref;
      this.#names.set(id, name);
    }
    return `/${name}`;
  }

  resources(): PDFDict {
    return this.pdf.context.obj(Object.fromEntries(this.#resources));
  }

  content(): string {
    return this.#lines.join('\n');
  }

  /** Register the stream as a transparency group, limited to `area`. */
  form(area: Bounds): PDFRef {
    const { context } = this.pdf;
    return context.register(
      context.flateStream(this.content(), {
        Type: 'XObject',
        Subtype: 'Form',
        BBox: bbox(area),
        Resources: this.resources(),
        Group: { S: 'Transparency', CS: 'DeviceRGB', I: true },
      }),
    );
  }

  /** Register the stream as the cell of a pattern. */
  tile(width: number, height: number, matrix: Matrix): PDFRef {
    const { context } = this.pdf;
    return context.register(
      context.flateStream(this.content(), {
        Type: 'Pattern',
        PatternType: 1,
        PaintType: 1,
        TilingType: 1,
        BBox: [0, 0, width, height],
        XStep: width,
        YStep: height,
        Matrix: [...matrix],
        Resources: this.resources(),
      }),
    );
  }

  /** Make the stream the content of an empty page. */
  page(size: readonly [number, number]): void {
    const { context } = this.pdf;
    const page = this.pdf.addPage([...size]);
    page.node.set(PDFName.of('Resources'), this.resources());
    page.node.set(PDFName.of('Contents'), context.register(context.flateStream(this.content())));
    page.node.set(PDFName.of('Group'), context.obj({ S: 'Transparency', CS: 'DeviceRGB' }));
  }
}

/** @internal */
export const bbox = ({ x, y, width, height }: Bounds): number[] => [x, y, x + width, y + height];
