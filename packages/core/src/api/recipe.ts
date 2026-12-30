/**
 * Recipes: the serializable form of a pipeline.
 *
 * A recipe never contains file bytes nor passwords. Files are referenced by input id
 * (`{ "$input": "annex" }`) and secrets by name (`{ "$secret": "userPassword" }`); both are
 * supplied when the recipe runs. That makes recipes safe to log, store, put in a URL
 * (playground) or send to a server.
 */
import type { OpName } from './operations.ts';

/** Any JSON value. @public */
export type JsonValue =
  string | number | boolean | null | readonly JsonValue[] | { readonly [key: string]: JsonValue };

/** Reference to a recipe input, used in place of file bytes. @public */
export interface InputRef {
  readonly $input: string;
}

/** Reference to a secret (password) supplied at run time. @public */
export interface SecretRef {
  readonly $secret: string;
}

/** Kind of file an input holds. @public */
export type InputKind = 'pdf' | 'image' | 'font' | 'file';

/** @public */
export interface RecipeInput {
  readonly id: string;
  readonly kind: InputKind;
  /**
   * Password of an encrypted input: a secret reference resolved by `runRecipe`, or the clear
   * value when the recipe was built with `toRecipe({ includeSecrets: true })`.
   */
  readonly password?: SecretRef | string;
}

/** @public */
export interface RecipeStep {
  readonly op: OpName;
  /** Operation arguments as JSON, with `$input` / `$secret` references. Validated per op. */
  readonly args: { readonly [key: string]: JsonValue };
}

/** What a recipe produces. Options are those of the matching terminal method. @public */
export type RecipeOutput =
  | { readonly kind: 'pdf'; readonly options?: { readonly [key: string]: JsonValue } }
  | { readonly kind: 'pdfs'; readonly options?: { readonly [key: string]: JsonValue } }
  | { readonly kind: 'images'; readonly options?: { readonly [key: string]: JsonValue } }
  | { readonly kind: 'text'; readonly options?: { readonly [key: string]: JsonValue } }
  | { readonly kind: 'tables'; readonly options?: { readonly [key: string]: JsonValue } }
  | { readonly kind: 'imageFiles'; readonly options?: { readonly [key: string]: JsonValue } }
  | { readonly kind: 'info' };

/** @public */
export interface Recipe {
  /** Format version. Bumped only on incompatible changes; old versions keep running. */
  readonly version: 2;
  /** The first input is the main document (`pdf(input)`), unless the recipe starts with `fromImages`,
   * `fromText`, `fromMarkdown` or `fromSVG`. */
  readonly inputs: readonly RecipeInput[];
  readonly steps: readonly RecipeStep[];
  readonly output: RecipeOutput;
}

/**
 * A recipe made by PDF Bastion 0.1 to 0.4. `runRecipe` converts it: the result is the same as with
 * the version that made it.
 *
 * @public
 */
export interface RecipeV1 extends Omit<Recipe, 'version' | 'steps'> {
  readonly version: 1;
  /** Steps with the operations and options as they were named in that version. */
  readonly steps: readonly (Omit<RecipeStep, 'op'> & { readonly op: string })[];
}

/** @public */
export interface ToRecipeOptions {
  /**
   * Keep passwords in clear in the recipe instead of `$secret` references. Default `false`.
   * Only for recipes that never leave the process.
   */
  readonly includeSecrets?: boolean;
}
