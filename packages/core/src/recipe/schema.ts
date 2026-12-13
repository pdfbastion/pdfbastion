/**
 * Recipe validation (zod/mini: small and tree-shakable, the core entry has a 30 KB budget).
 */
import * as z from 'zod/mini';

import type { Recipe } from '../api/recipe.ts';
import { PdfBastionError } from '../errors.ts';
import { upgradeStep } from './upgrade.ts';

const id = z.string().check(z.minLength(1), z.maxLength(200));

/** @internal */
export const secretRefSchema: z.core.$ZodType<{ $secret: string }> = z.strictObject({
  $secret: id,
});
/** @internal */
export const inputRefSchema: z.core.$ZodType<{ $input: string }> = z.strictObject({ $input: id });

const jsonOptions = z.optional(z.record(z.string(), z.unknown()));

const recipeSchema = z.strictObject({
  version: z.literal([1, 2]),
  inputs: z
    .array(
      z.strictObject({
        id,
        kind: z.enum(['pdf', 'image', 'font', 'file']),
        password: z.optional(z.union([secretRefSchema, z.string()])),
      }),
    )
    .check(
      z.refine((inputs) => new Set(inputs.map((i) => i.id)).size === inputs.length, {
        message: 'Input ids must be unique',
      }),
    ),
  steps: z.array(z.strictObject({ op: id, args: z.record(z.string(), z.unknown()) })),
  output: z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('pdf'), options: jsonOptions }),
    z.strictObject({ kind: z.literal('pdfs'), options: jsonOptions }),
    z.strictObject({ kind: z.literal('images'), options: jsonOptions }),
    z.strictObject({ kind: z.literal('text'), options: jsonOptions }),
    z.strictObject({ kind: z.literal('imageFiles'), options: jsonOptions }),
    z.strictObject({ kind: z.literal('info') }),
  ]),
});

function issues(error: z.core.$ZodError): { path: string; message: string }[] {
  return error.issues.map((i) => ({ path: i.path.map(String).join('.'), message: i.message }));
}

/** Checks the shape of a recipe. Version 1 is converted to version 2. @internal */
export function parseRecipe(value: unknown): Recipe {
  const result = recipeSchema.safeParse(value);
  if (!result.success) {
    throw new PdfBastionError(
      'INVALID_RECIPE',
      `Invalid recipe: ${z.prettifyError(result.error)}`,
      {
        details: { issues: issues(result.error) },
      },
    );
  }
  const recipe = result.data;
  const steps = recipe.version === 1 ? recipe.steps.map(upgradeStep) : recipe.steps;
  return { ...recipe, version: 2, steps } as Recipe;
}

/**
 * Wraps a zod schema as an operation `parse` function that throws `INVALID_ARGUMENT`.
 *
 * @internal
 */
export function argsParser<T>(op: string, schema: z.core.$ZodType<T>): (args: unknown) => T {
  return (args) => {
    const result = z.safeParse(schema, args);
    if (!result.success) {
      throw new PdfBastionError(
        'INVALID_ARGUMENT',
        `Invalid arguments for "${op}": ${z.prettifyError(result.error)}`,
        { details: { op, issues: issues(result.error) } },
      );
    }
    return result.data;
  };
}

// ─── shared argument schemas ──────────────────────────────────────────────────────────────────

/** Page selection as it appears in recipes. @internal */
export type JsonPageSelection =
  | string
  | { from: number; to?: number | undefined }[]
  | (number | { from: number; to?: number | undefined })[];

/** @internal */
export type JsonPageSize =
  'A3' | 'A4' | 'A5' | 'Letter' | 'Legal' | 'Tabloid' | { width: number; height: number };

/** @internal */
export const pageNumberSchema: z.core.$ZodType<number> = z
  .int()
  .check(z.refine((n) => n !== 0, { message: 'Pages start at 1' }));

/** @internal */
export const pageSelectionSchema: z.core.$ZodType<JsonPageSelection> = z.union([
  z.string().check(z.minLength(1)),
  z
    .array(
      z.union([
        pageNumberSchema,
        z.strictObject({ from: pageNumberSchema, to: z.optional(pageNumberSchema) }),
      ]),
    )
    .check(z.minLength(1)),
]);

/** `#rgb`, `#rrggbb` or `#rrggbbaa`. @internal */
export const colorSchema: z.core.$ZodType<`#${string}`> = z.string().check(
  z.regex(/^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i, {
    message: 'Expected a color: #rgb, #rrggbb or #rrggbbaa',
  }),
) as z.core.$ZodType<`#${string}`>;

/** @internal */
export type JsonMargins =
  | number
  | {
      top?: number | undefined;
      right?: number | undefined;
      bottom?: number | undefined;
      left?: number | undefined;
    };

const margin = z.number().check(z.gte(0), z.lte(14_400));

/** @internal */
export const marginsSchema: z.core.$ZodType<JsonMargins> = z.union([
  margin,
  z.strictObject({
    top: z.optional(margin),
    right: z.optional(margin),
    bottom: z.optional(margin),
    left: z.optional(margin),
  }),
]);

/** @internal */
export const pageSizeSchema: z.core.$ZodType<JsonPageSize> = z.union([
  z.enum(['A3', 'A4', 'A5', 'Letter', 'Legal', 'Tabloid']),
  z.strictObject({
    width: z.number().check(z.positive(), z.lte(14_400)),
    height: z.number().check(z.positive(), z.lte(14_400)),
  }),
]);
