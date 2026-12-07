/**
 * Named page sizes, in PDF points (portrait).
 */
import type { JsonPageSize } from '../recipe/schema.ts';

/** @internal */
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
