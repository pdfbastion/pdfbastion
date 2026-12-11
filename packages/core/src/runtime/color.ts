/**
 * Colors as written in options: `#rgb`, `#rrggbb` or `#rrggbbaa`.
 */
import type { Color } from '../api/geometry.ts';

/** `#rgb`, `#rrggbb` or `#rrggbbaa` → [r, g, b, a], 0–255. @internal */
export function parseColor(color: Color): [number, number, number, number] {
  let hex = color.slice(1);
  if (hex.length === 3) hex = [...hex].map((c) => c + c).join('');
  const value = (i: number): number => Number.parseInt(hex.slice(i, i + 2), 16);
  return [value(0), value(2), value(4), hex.length === 8 ? value(6) : 255];
}
