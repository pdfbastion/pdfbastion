/**
 * Core of PDF Bastion: pipeline, recipes, planner, workers, errors and page, render and create
 * operations.
 *
 * Step 2 (ADR 0001) defines the public types; the runtime functions (`pdf`, `fromImages`,
 * `openDocument`, `runRecipe`, `configure`, `use`) are implemented from step 4 on.
 *
 * @packageDocumentation
 */
export { ERROR_CODES, PdfBastionError, isPdfBastionError } from './errors.ts';
export type { ErrorCode, PdfBastionErrorOptions } from './errors.ts';

export type { BastionConfig, ConfigureFunction, WasmAsset } from './api/config.ts';
export type {
  Annotation,
  Bookmark,
  FormField,
  OpenDocumentFunction,
  PdfDocument,
  PdfPage,
  SearchHit,
} from './api/document.ts';
export type {
  Anchor,
  Color,
  Margins,
  PageSize,
  PageSizeName,
  Point,
  Points,
  Rect,
} from './api/geometry.ts';
export type {
  BinaryInput,
  FontInput,
  ImageInput,
  NamedPdfInput,
  OpenOptions,
  PdfInput,
  PdfSource,
} from './api/inputs.ts';
export type * from './api/operations.ts';
export type { PageNumber, PageRange, PageSelection } from './api/pages.ts';
export type {
  ExtractImagesOptions,
  FromImagesFunction,
  PdfFunction,
  PdfPipeline,
  Progress,
  RunOptions,
  SaveOptions,
  SplitPipeline,
  ToImagesOptions,
  ToTextOptions,
} from './api/pipeline.ts';
export type { EngineId, PdfBastionPlugin, UseFunction } from './api/plugin.ts';
export type {
  InputKind,
  InputRef,
  JsonValue,
  Recipe,
  RecipeInput,
  RecipeOutput,
  RecipeStep,
  SecretRef,
  ToRecipeOptions,
} from './api/recipe.ts';
export type {
  DocumentInfo,
  DocumentMetadata,
  ImageFormat,
  OutputFile,
  PageInfo,
  PdfBastionWarning,
  RenderedPage,
  TextRun,
} from './api/results.ts';
export type { RecipeResult, RunRecipeFunction, RunRecipeOptions } from './api/run.ts';
