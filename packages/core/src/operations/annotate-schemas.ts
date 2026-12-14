/**
 * Argument schemas of the operations implemented by `@pdfbastion/annotate` (recipe/JSON form).
 * They live in core, next to the other official schemas, and reach the plugin through
 * `@pdfbastion/core/internal`.
 */
import * as z from 'zod/mini';

import {
  colorSchema,
  inputRefSchema,
  type JsonPageSelection,
  pageNumberSchema,
  pageSelectionSchema,
} from '../recipe/schema.ts';
import {
  type JsonPoint,
  type JsonRect,
  type JsonTextStyle,
  lengthSchema,
  pointSchema,
  rectSchema,
  textStyleShape,
} from './content-schemas.ts';

type Opt<T> = T | undefined;
type Hex = `#${string}`;

/** An annotation as recipes store it. @internal */
export type JsonAnnotation =
  | {
      type: 'highlight' | 'underline' | 'strikeout';
      page: number;
      areas: JsonRect[];
      color?: Opt<Hex>;
      note?: Opt<string>;
    }
  | { type: 'note'; page: number; at: JsonPoint; text: string }
  | ({ type: 'freeText'; page: number; area: JsonRect; text: string } & JsonTextStyle)
  | { type: 'ink'; page: number; paths: JsonPoint[][]; color?: Opt<Hex>; width?: Opt<number> }
  | { type: 'stamp'; page: number; area: JsonRect; image: { $input: string } };

/** Validated arguments of the annotate operations. @internal */
export interface AnnotateArgsMap {
  addAnnotations: { annotations: JsonAnnotation[] };
  removeAnnotations: {
    pages?: Opt<JsonPageSelection>;
    types?: Opt<string[]>;
    ids?: Opt<string[]>;
  };
  flattenAnnotations: { pages?: Opt<JsonPageSelection> };
  importXfdf: { xfdf: string; replace?: Opt<boolean> };
}

/** @internal */
export type AnnotateOp = keyof AnnotateArgsMap;
/** @internal */
export type AnnotateArgs<K extends AnnotateOp> = AnnotateArgsMap[K];

const contentsSchema = z.string().check(z.maxLength(100_000));
const nonEmptyText = z.string().check(z.minLength(1), z.maxLength(100_000));

const annotationSchema: z.core.$ZodType<JsonAnnotation> = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.enum(['highlight', 'underline', 'strikeout']),
    page: pageNumberSchema,
    areas: z.array(rectSchema).check(z.minLength(1), z.maxLength(1000)),
    color: z.optional(colorSchema),
    note: z.optional(contentsSchema),
  }),
  z.strictObject({
    type: z.literal('note'),
    page: pageNumberSchema,
    at: pointSchema,
    text: contentsSchema,
  }),
  z.strictObject({
    type: z.literal('freeText'),
    page: pageNumberSchema,
    area: rectSchema,
    text: nonEmptyText,
    ...textStyleShape,
  }),
  z.strictObject({
    type: z.literal('ink'),
    page: pageNumberSchema,
    paths: z
      .array(z.array(pointSchema).check(z.minLength(1), z.maxLength(100_000)))
      .check(z.minLength(1), z.maxLength(1000)),
    color: z.optional(colorSchema),
    width: z.optional(lengthSchema),
  }),
  z.strictObject({
    type: z.literal('stamp'),
    page: pageNumberSchema,
    area: rectSchema,
    image: inputRefSchema,
  }),
]);

const nameList = z
  .array(z.string().check(z.minLength(1), z.maxLength(200)))
  .check(z.minLength(1), z.maxLength(1000));

/** @internal */
export const annotateSchemas: { readonly [K in AnnotateOp]: z.core.$ZodType<AnnotateArgsMap[K]> } =
  {
    addAnnotations: z.strictObject({
      annotations: z.array(annotationSchema).check(z.minLength(1), z.maxLength(10_000)),
    }),
    removeAnnotations: z.strictObject({
      pages: z.optional(pageSelectionSchema),
      types: z.optional(nameList),
      ids: z.optional(nameList),
    }),
    flattenAnnotations: z.strictObject({ pages: z.optional(pageSelectionSchema) }),
    importXfdf: z.strictObject({
      xfdf: z.string().check(z.minLength(1), z.maxLength(50_000_000)),
      replace: z.optional(z.boolean()),
    }),
  };
