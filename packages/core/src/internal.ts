/**
 * `@pdfbastion/core/internal`: building blocks for the official plugins (`@pdfbastion/forms`…).
 * Not a public API: it changes without notice. Official packages are released together, at the
 * same version, so they always match.
 *
 * @packageDocumentation
 * @internal
 */
export { argsParser } from './recipe/schema.ts';
export { formsSchemas } from './operations/forms-schemas.ts';
export type { FormsArgs, FormsArgsMap, FormsOp } from './operations/forms-schemas.ts';
export { annotateSchemas } from './operations/annotate-schemas.ts';
export type {
  AnnotateArgs,
  AnnotateArgsMap,
  AnnotateOp,
  JsonAnnotation,
} from './operations/annotate-schemas.ts';
export { optimizeSchemas } from './operations/optimize-schemas.ts';
export type { OptimizeArgs, OptimizeArgsMap, OptimizeOp } from './operations/optimize-schemas.ts';
export { secureSchemas } from './operations/secure-schemas.ts';
export { cutMatches, hasMatch, queryPattern } from './runtime/text-pattern.ts';
export type { JsonPattern } from './runtime/text-pattern.ts';
export type { SecureArgs, SecureArgsMap, SecureOp } from './operations/secure-schemas.ts';
