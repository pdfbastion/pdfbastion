/**
 * Running a recipe.
 */
import type { BinaryInput } from './inputs.ts';
import type { RunOptions } from './pipeline.ts';
import type { Recipe, RecipeV1 } from './recipe.ts';
import type { DocumentInfo, OutputFile, RenderedPage, Table, TextRun } from './results.ts';

/** @public */
export interface RunRecipeOptions extends RunOptions {
  /** Bytes of every recipe input, by id. */
  readonly inputs: Readonly<Record<string, BinaryInput>>;
  /** Values of the recipe's `$secret` references (passwords), by name. */
  readonly secrets?: Readonly<Record<string, string>>;
}

/** Result of `runRecipe`, discriminated by the recipe's `output.kind`. @public */
export type RecipeResult =
  | { readonly kind: 'pdf'; readonly bytes: Uint8Array<ArrayBuffer> }
  | { readonly kind: 'pdfs'; readonly files: readonly OutputFile[] }
  | { readonly kind: 'images'; readonly images: readonly RenderedPage[] }
  | { readonly kind: 'text'; readonly text: string | readonly TextRun[] }
  /** `toTables()`: the tables found in the text. */
  | { readonly kind: 'tables'; readonly tables: readonly Table[] }
  /** `extractImages()`: the images drawn on the pages. */
  | { readonly kind: 'imageFiles'; readonly files: readonly OutputFile[] }
  | { readonly kind: 'info'; readonly info: DocumentInfo };

/** `runRecipe(recipe, options)`: validate then execute a recipe, of this version or an older one. @public */
export type RunRecipeFunction = (
  recipe: Recipe | RecipeV1,
  options: RunRecipeOptions,
) => Promise<RecipeResult>;
