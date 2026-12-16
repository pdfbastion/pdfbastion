/**
 * Argument schemas of the operations implemented by `@pdfbastion/forms` (recipe/JSON form).
 * They live in core, next to the other official schemas, and reach the plugin through
 * `@pdfbastion/core/internal`.
 */
import * as z from 'zod/mini';

import type { Anchor } from '../api/geometry.ts';
import {
  inputRefSchema,
  type JsonPageSelection,
  pageNumberSchema,
  pageSelectionSchema,
} from '../recipe/schema.ts';
import {
  anchorSchema,
  type JsonRect,
  type JsonTextStyle,
  rectSchema,
  textSchema,
  textStyleShape,
} from './content-schemas.ts';

type Opt<T> = T | undefined;

interface FieldCommon {
  name: string;
  required?: Opt<boolean>;
  readOnly?: Opt<boolean>;
  tooltip?: Opt<string>;
}

interface Placed {
  page: number;
  area: JsonRect;
}

/** A field to create, as it appears in recipes. @internal */
export type JsonFormField = FieldCommon &
  (
    | ({
        type: 'text';
        value?: Opt<string>;
        multiline?: Opt<boolean>;
        maxLength?: Opt<number>;
        fontSize?: Opt<number>;
      } & Placed)
    | ({ type: 'checkbox'; checked?: Opt<boolean> } & Placed)
    | { type: 'radio'; options: ({ value: string } & Placed)[]; selected?: Opt<string> }
    | ({
        type: 'dropdown';
        options: string[];
        value?: Opt<string>;
        editable?: Opt<boolean>;
      } & Placed)
    | ({
        type: 'listbox';
        options: string[];
        values?: Opt<string[]>;
        multiple?: Opt<boolean>;
      } & Placed)
    | ({ type: 'signature' } & Placed)
  );

/** Validated arguments of the forms operations. @internal */
export interface FormsArgsMap {
  addFormFields: { fields: JsonFormField[] };
  fillForm: {
    values: Record<string, string | boolean | string[] | null>;
    ignoreUnknownFields?: Opt<boolean>;
    flatten?: Opt<boolean>;
  };
  flattenForm: Record<never, never>;
  signVisual: {
    signature: { image: { $input: string } } | ({ text: string } & JsonTextStyle);
    pages: JsonPageSelection;
    area: JsonRect;
    date?: Opt<boolean | { locale?: Opt<string>; style?: Opt<'short' | 'long'> }>;
    initials?: Opt<{ text: string; position?: Opt<Anchor> } & JsonTextStyle>;
  };
}

/** @internal */
export type FormsOp = keyof FormsArgsMap;
/** @internal */
export type FormsArgs<K extends FormsOp> = FormsArgsMap[K];

const fieldCommon = {
  name: z.string().check(
    z.maxLength(500),
    z.regex(/^[^.]+(\.[^.]+)*$/, {
      message: 'Expected a field name, without empty parts between dots',
    }),
  ),
  required: z.optional(z.boolean()),
  readOnly: z.optional(z.boolean()),
  tooltip: z.optional(z.string().check(z.maxLength(1000))),
};
const placed = { page: pageNumberSchema, area: rectSchema };
const choices = z.array(z.string().check(z.minLength(1), z.maxLength(1000))).check(
  z.minLength(1),
  z.maxLength(5000),
  z.refine((options) => new Set(options).size === options.length, {
    message: 'Each option can only be given once',
  }),
);

const formFieldSchema: z.core.$ZodType<JsonFormField> = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('text'),
    ...fieldCommon,
    ...placed,
    value: z.optional(z.string().check(z.maxLength(100_000))),
    multiline: z.optional(z.boolean()),
    maxLength: z.optional(z.int().check(z.minimum(1), z.maximum(100_000))),
    fontSize: z.optional(z.number().check(z.gte(1), z.lte(1000))),
  }),
  z.strictObject({
    type: z.literal('checkbox'),
    ...fieldCommon,
    ...placed,
    checked: z.optional(z.boolean()),
  }),
  z.strictObject({
    type: z.literal('radio'),
    ...fieldCommon,
    options: z
      .array(
        z.strictObject({ value: z.string().check(z.minLength(1), z.maxLength(1000)), ...placed }),
      )
      .check(
        z.minLength(1),
        z.maxLength(1000),
        z.refine((options) => new Set(options.map(({ value }) => value)).size === options.length, {
          message: 'Each option can only be given once',
        }),
      ),
    selected: z.optional(z.string()),
  }),
  z.strictObject({
    type: z.literal('dropdown'),
    ...fieldCommon,
    ...placed,
    options: choices,
    value: z.optional(z.string()),
    editable: z.optional(z.boolean()),
  }),
  z.strictObject({
    type: z.literal('listbox'),
    ...fieldCommon,
    ...placed,
    options: choices,
    values: z.optional(z.array(z.string())),
    multiple: z.optional(z.boolean()),
  }),
  z.strictObject({ type: z.literal('signature'), ...fieldCommon, ...placed }),
]);

/** @internal */
export const formsSchemas: { readonly [K in FormsOp]: z.core.$ZodType<FormsArgsMap[K]> } = {
  addFormFields: z.strictObject({
    fields: z.array(formFieldSchema).check(z.minLength(1), z.maxLength(5000)),
  }),
  fillForm: z.strictObject({
    values: z.record(
      z.string().check(z.minLength(1)),
      z.nullable(z.union([z.string(), z.boolean(), z.array(z.string())])),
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
    pages: pageSelectionSchema,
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
