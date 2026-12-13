/**
 * Argument schema of the operation implemented by `@pdfbastion/ocr` (recipe/JSON form). It lives
 * in core, next to the other official schemas, and reaches the plugin through
 * `@pdfbastion/core/internal`.
 */
import * as z from 'zod/mini';

import type { InputRef } from '../api/recipe.ts';
import { inputRefSchema, type JsonPageSelection, pageSelectionSchema } from '../recipe/schema.ts';

type Opt<T> = T | undefined;

/** @internal */
export interface OcrArgsMap {
  ocr: {
    language: InputRef;
    pages?: Opt<JsonPageSelection>;
    force?: Opt<boolean>;
    dpi?: Opt<number>;
  };
}
/** @internal */
export type OcrArgs = OcrArgsMap['ocr'];

/** @internal */
export const ocrSchemas: { readonly ocr: z.core.$ZodType<OcrArgs> } = {
  ocr: z.strictObject({
    language: inputRefSchema,
    pages: z.optional(pageSelectionSchema),
    force: z.optional(z.boolean()),
    dpi: z.optional(z.number().check(z.gte(72), z.lte(600))),
  }),
};
