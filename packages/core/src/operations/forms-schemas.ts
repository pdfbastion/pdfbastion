/**
 * Argument schemas of the operations implemented by `@pdfbastion/forms` (recipe/JSON form).
 * They live in core, next to the other official schemas, and reach the plugin through
 * `@pdfbastion/core/internal`.
 */
import * as z from 'zod/mini';

import type { Anchor } from '../api/geometry.ts';
import { inputRefSchema, pageNumberSchema } from '../recipe/schema.ts';
import {
  anchorSchema,
  type JsonRect,
  type JsonTextStyle,
  rectSchema,
  textSchema,
  textStyleShape,
} from './content-schemas.ts';

type Opt<T> = T | undefined;

/** Validated arguments of the forms operations. @internal */
export interface FormsArgsMap {
  fillForm: {
    values: Record<string, string | boolean | string[]>;
    ignoreUnknownFields?: Opt<boolean>;
    flatten?: Opt<boolean>;
  };
  flattenForm: Record<never, never>;
  signVisual: {
    signature: { image: { $input: string } } | ({ text: string } & JsonTextStyle);
    page: number | 'all' | 'last';
    area: JsonRect;
    date?: Opt<boolean | { locale?: Opt<string>; style?: Opt<'short' | 'long'> }>;
    initials?: Opt<{ text: string; position?: Opt<Anchor> } & JsonTextStyle>;
  };
}

/** @internal */
export type FormsOp = keyof FormsArgsMap;
/** @internal */
export type FormsArgs<K extends FormsOp> = FormsArgsMap[K];

/** @internal */
export const formsSchemas: { readonly [K in FormsOp]: z.core.$ZodType<FormsArgsMap[K]> } = {
  fillForm: z.strictObject({
    values: z.record(
      z.string().check(z.minLength(1)),
      z.union([z.string(), z.boolean(), z.array(z.string())]),
    ),
    ignoreUnknownFields: z.optional(z.boolean()),
    flatten: z.optional(z.boolean()),
  }),
  flattenForm: z.strictObject({}),
  signVisual: z.strictObject({
    signature: z.union([
      z.strictObject({ image: inputRefSchema }),
      z.strictObject({ text: textSchema, ...textStyleShape }),
    ]),
    page: z.union([pageNumberSchema, z.literal('all'), z.literal('last')]),
    area: rectSchema,
    date: z.optional(
      z.union([
        z.boolean(),
        z.strictObject({
          locale: z.optional(z.string().check(z.minLength(2), z.maxLength(100))),
          style: z.optional(z.enum(['short', 'long'])),
        }),
      ]),
    ),
    initials: z.optional(
      z.strictObject({ text: textSchema, position: z.optional(anchorSchema), ...textStyleShape }),
    ),
  }),
};
