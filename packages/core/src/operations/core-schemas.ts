/**
 * Argument schemas of the operations implemented by `@pdfbastion/core` (recipe/JSON form).
 */
import * as z from 'zod/mini';

import {
  inputRefSchema,
  type JsonMargins,
  type JsonPageSelection,
  type JsonPageSize,
  marginsSchema,
  pageNumberSchema,
  pageSelectionSchema,
  pageSizeSchema,
} from '../recipe/schema.ts';

type Opt<T> = T | undefined;
type Naming = { fileName?: Opt<string> };
type NullableText = Opt<string | null>;

/** Validated arguments of the core operations (recipe/JSON form). @internal */
export interface CoreArgsMap {
  fromImages: {
    images: { $input: string }[];
    pageSize?: Opt<JsonPageSize | 'image'>;
    orientation?: Opt<'auto' | 'portrait' | 'landscape'>;
    margin?: Opt<JsonMargins>;
    fit?: Opt<'contain' | 'cover' | 'stretch'>;
  };
  merge: {
    inputs: { $input: string }[];
    at?: Opt<'start' | 'end' | { after: number }>;
    bookmarks?: Opt<boolean>;
  };
  split:
    | ({ ranges: JsonPageSelection[] } & Naming)
    | ({ every: number } & Naming)
    | ({ maxBytes: number } & Naming)
    | ({ byBookmarks: { level?: Opt<number> } } & Naming);
  extract: { pages: JsonPageSelection };
  removePages: { pages: JsonPageSelection };
  reorder: { order: number[] };
  rotate: { pages?: Opt<JsonPageSelection>; degrees: 90 | 180 | 270 | -90 | -180 | -270 };
  duplicate: { pages: JsonPageSelection; copies?: Opt<number> };
  insertBlank: { after?: Opt<number>; count?: Opt<number>; size?: Opt<JsonPageSize> };
  setMetadata: {
    title?: NullableText;
    author?: NullableText;
    subject?: NullableText;
    keywords?: Opt<string[] | null>;
    creator?: NullableText;
    producer?: NullableText;
    creationDate?: NullableText;
    modificationDate?: NullableText;
  };
}

const fileName = { fileName: z.optional(z.string().check(z.minLength(1), z.maxLength(200))) };
const isoDate = z
  .string()
  .check(z.refine((s) => !Number.isNaN(Date.parse(s)), { message: 'Expected an ISO 8601 date' }));
const nullableText = z.optional(z.nullable(z.string()));

/** @internal */
export const coreSchemas: { readonly [K in keyof CoreArgsMap]: z.core.$ZodType<CoreArgsMap[K]> } = {
  fromImages: z.strictObject({
    images: z.array(inputRefSchema).check(z.minLength(1), z.maxLength(5000)),
    pageSize: z.optional(z.union([pageSizeSchema, z.literal('image')])),
    orientation: z.optional(z.enum(['auto', 'portrait', 'landscape'])),
    margin: z.optional(marginsSchema),
    fit: z.optional(z.enum(['contain', 'cover', 'stretch'])),
  }),
  merge: z.strictObject({
    inputs: z.array(inputRefSchema).check(z.minLength(1)),
    at: z.optional(
      z.union([z.literal('start'), z.literal('end'), z.strictObject({ after: z.int() })]),
    ),
    bookmarks: z.optional(z.boolean()),
  }),
  split: z.union([
    z.strictObject({ ranges: z.array(pageSelectionSchema).check(z.minLength(1)), ...fileName }),
    z.strictObject({ every: z.int().check(z.minimum(1)), ...fileName }),
    z.strictObject({ maxBytes: z.int().check(z.minimum(1024)), ...fileName }),
    z.strictObject({
      byBookmarks: z.strictObject({
        level: z.optional(z.int().check(z.minimum(1), z.maximum(10))),
      }),
      ...fileName,
    }),
  ]),
  extract: z.strictObject({ pages: pageSelectionSchema }),
  removePages: z.strictObject({ pages: pageSelectionSchema }),
  reorder: z.strictObject({ order: z.array(pageNumberSchema).check(z.minLength(1)) }),
  rotate: z.strictObject({
    pages: z.optional(pageSelectionSchema),
    degrees: z.literal([90, 180, 270, -90, -180, -270]),
  }),
  duplicate: z.strictObject({
    pages: pageSelectionSchema,
    copies: z.optional(z.int().check(z.minimum(1), z.maximum(100))),
  }),
  insertBlank: z.strictObject({
    after: z.optional(z.int()),
    count: z.optional(z.int().check(z.minimum(1), z.maximum(1000))),
    size: z.optional(pageSizeSchema),
  }),
  setMetadata: z.strictObject({
    title: nullableText,
    author: nullableText,
    subject: nullableText,
    keywords: z.optional(z.nullable(z.array(z.string()))),
    creator: nullableText,
    producer: nullableText,
    creationDate: z.optional(z.nullable(isoDate)),
    modificationDate: z.optional(z.nullable(isoDate)),
  }),
};

/** @internal */
export type CoreOp = keyof CoreArgsMap;
/** @internal */
export type CoreArgs<K extends CoreOp> = CoreArgsMap[K];
