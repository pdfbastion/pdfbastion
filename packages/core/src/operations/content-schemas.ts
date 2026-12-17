/**
 * Argument schemas shared by the content operations (`addText`, `watermark`…) and the forms
 * plugin (`signVisual`): fonts, text style, points, rectangles, anchors.
 */
import * as z from 'zod/mini';

import type { Anchor } from '../api/geometry.ts';
import type { StandardFont } from '../api/operations.ts';
import { colorSchema, inputRefSchema } from '../recipe/schema.ts';

type Opt<T> = T | undefined;

/** @internal */
export const STANDARD_FONTS: readonly StandardFont[] = [
  'Helvetica',
  'Helvetica-Bold',
  'Helvetica-Oblique',
  'Helvetica-BoldOblique',
  'Times-Roman',
  'Times-Bold',
  'Times-Italic',
  'Times-BoldItalic',
  'Courier',
  'Courier-Bold',
  'Courier-Oblique',
  'Courier-BoldOblique',
  'Symbol',
  'ZapfDingbats',
];

/** @internal */
export type JsonFont = StandardFont | { file: { $input: string } };

/** @internal */
export interface JsonTextStyle {
  font?: Opt<JsonFont>;
  size?: Opt<number>;
  color?: Opt<`#${string}`>;
  opacity?: Opt<number>;
}

/** @internal */
export interface JsonPoint {
  x: number;
  y: number;
}

/** @internal */
export interface JsonRect extends JsonPoint {
  width: number;
  height: number;
}

/** Coordinates may fall outside the page (partly visible content), within reason. */
const coordinate = z.number().check(z.gte(-100_000), z.lte(100_000));
const length = z.number().check(z.positive(), z.lte(100_000));

/** @internal */
export const fontSchema: z.core.$ZodType<JsonFont> = z.union([
  z.enum(STANDARD_FONTS as [StandardFont, ...StandardFont[]]),
  z.strictObject({ file: inputRefSchema }),
]);

/** @internal */
export const opacitySchema: z.core.$ZodType<number> = z.number().check(z.gte(0), z.lte(1));

/** Fields of `TextStyle`, to spread into an object schema. @internal */
export const textStyleShape: {
  font: z.ZodMiniOptional<z.core.$ZodType<JsonFont>>;
  size: z.ZodMiniOptional<z.core.$ZodType<number>>;
  color: z.ZodMiniOptional<z.core.$ZodType<`#${string}`>>;
  opacity: z.ZodMiniOptional<z.core.$ZodType<number>>;
} = {
  font: z.optional(fontSchema),
  size: z.optional(z.number().check(z.positive(), z.lte(1000))),
  color: z.optional(colorSchema),
  opacity: z.optional(opacitySchema),
};

type NumberSchema = z.core.$ZodType<number>;

/** Fields of a rectangle, to spread into an object schema. @internal */
export const rectShape: {
  x: NumberSchema;
  y: NumberSchema;
  width: NumberSchema;
  height: NumberSchema;
} = { x: coordinate, y: coordinate, width: length, height: length };

/** @internal */
export const pointSchema: z.core.$ZodType<JsonPoint> = z.strictObject({
  x: coordinate,
  y: coordinate,
});

/** @internal */
export const rectSchema: z.core.$ZodType<JsonRect> = z.strictObject(rectShape);

/** A coordinate: may fall outside the page, within reason. @internal */
export const coordinateSchema: NumberSchema = coordinate;

/** @internal */
export const lengthSchema: z.core.$ZodType<number> = length;

/** A margin from the page edges. @internal */
export const marginSchema: z.core.$ZodType<number> = z.number().check(z.gte(0), z.lte(14_400));

/** Degrees, clockwise. @internal */
export const angleSchema: z.core.$ZodType<number> = z.number().check(z.gte(-3600), z.lte(3600));

/** @internal */
export const anchorSchema: z.core.$ZodType<Anchor> = z.enum([
  'top-left',
  'top',
  'top-right',
  'left',
  'center',
  'right',
  'bottom-left',
  'bottom',
  'bottom-right',
]);

/** Text drawn on pages: not empty, within reason. @internal */
export const textSchema: z.core.$ZodType<string> = z
  .string()
  .check(z.minLength(1), z.maxLength(100_000));

/** A drawn signature, in recipe form. @internal */
export type JsonSignature = { image: { $input: string } } | ({ text: string } & JsonTextStyle);

/** @internal */
export const signatureSchema: z.core.$ZodType<JsonSignature> = z.union([
  z.strictObject({ image: inputRefSchema }),
  z.strictObject({ text: textSchema, ...textStyleShape }),
]);
