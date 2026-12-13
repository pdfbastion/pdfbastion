/**
 * Page sizes and margins, in PDF points.
 */
import type { JsonMargins, JsonPageSize } from '../recipe/schema.ts';

/** Portrait. @internal */
export const PAGE_SIZES: Readonly<
  Record<Exclude<JsonPageSize, object>, readonly [number, number]>
> = {
  A3: [841.89, 1190.55],
  A4: [595.28, 841.89],
  A5: [419.53, 595.28],
  Letter: [612, 792],
  Legal: [612, 1008],
  Tabloid: [792, 1224],
};

/** Width and height in points of a validated page size. @internal */
export function pageSizePoints(size: JsonPageSize): [number, number] {
  if (typeof size === 'string') {
    const [width, height] = PAGE_SIZES[size];
    return [width, height];
  }
  return [size.width, size.height];
}

/** The margin of each side. @internal */
export function marginSides(margin: JsonMargins | undefined): {
  top: number;
  right: number;
  bottom: number;
  left: number;
} {
  if (margin === undefined) return { top: 0, right: 0, bottom: 0, left: 0 };
  if (typeof margin === 'number')
    return { top: margin, right: margin, bottom: margin, left: margin };
  return {
    top: margin.top ?? 0,
    right: margin.right ?? 0,
    bottom: margin.bottom ?? 0,
    left: margin.left ?? 0,
  };
}
