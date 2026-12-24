/**
 * Argument schemas of the operations implemented by `@pdfbastion/optimize` (recipe/JSON form).
 * They live in core, next to the other official schemas, and reach the plugin through
 * `@pdfbastion/core/internal`.
 */
import * as z from 'zod/mini';

type Opt<T> = T | undefined;

/** @internal */
export interface OptimizeArgsMap {
  compress: {
    level?: Opt<'light' | 'balanced' | 'strong'>;
    imageDpi?: Opt<number>;
    imageQuality?: Opt<number>;
  };
  grayscale: Record<string, never>;
}
/** @internal */
export type OptimizeOp = keyof OptimizeArgsMap;
/** @internal */
export type OptimizeArgs<K extends OptimizeOp> = OptimizeArgsMap[K];

/** @internal */
export const optimizeSchemas: { readonly [K in OptimizeOp]: z.core.$ZodType<OptimizeArgsMap[K]> } =
  {
    compress: z.strictObject({
      level: z.optional(z.enum(['light', 'balanced', 'strong'])),
      imageDpi: z.optional(z.number().check(z.gte(36), z.lte(1200))),
      imageQuality: z.optional(z.int().check(z.minimum(1), z.maximum(100))),
    }),
    grayscale: z.strictObject({}),
  };
