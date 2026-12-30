/**
 * Core of PDF Bastion: pipeline, recipes, planner, workers, errors, `openDocument`, and page,
 * render, text and create operations.
 *
 * @packageDocumentation
 */
export { checkAccessibility } from './accessibility.ts';
export { configure } from './config.ts';
export { tableToCSV } from './csv.ts';
export type { TableToCSVOptions } from './csv.ts';
export { openDocument } from './document.ts';
export { ERROR_CODES, PdfBastionError, isPdfBastionError } from './errors.ts';
export { fromImages, fromMarkdown, fromSVG, fromText, pdf, runRecipe } from './pipeline.ts';
export { use } from './runtime/registry.ts';
export { WARNING_CODES } from './warnings.ts';
export type { ErrorCode, PdfBastionErrorOptions } from './errors.ts';
export type { WarningCode } from './warnings.ts';

export type * from './api/accessibility.ts';
export type { BastionConfig, ConfigureFunction, WasmAsset } from './api/config.ts';
export type {
  Annotation,
  AttachmentInfo,
  Bookmark,
  FormField,
  FormFieldWidget,
  Layer,
  OpenDocumentFunction,
  PdfDocument,
  PdfPage,
  PersonalDataHit,
  ReadOptions,
  RenderOptions,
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
  FromMarkdownFunction,
  FromTextFunction,
  PdfFunction,
  PdfPipeline,
  Progress,
  RunOptions,
  SaveOptions,
  SaveAllOptions,
  SplitPipeline,
  ToImagesOptions,
  ToMarkdownOptions,
  ToTablesOptions,
  ToTextOptions,
} from './api/pipeline.ts';
export type {
  EngineAdapter,
  ImageConverter,
  ImageConverterContext,
  EngineId,
  EngineOpenOptions,
  EngineSaveOptions,
  OperationContext,
  OperationDefinition,
  OperationImplementation,
  OperationOutput,
  PdfBastionPlugin,
  UseFunction,
} from './api/plugin.ts';
export type {
  InputKind,
  InputRef,
  JsonValue,
  Recipe,
  RecipeInput,
  RecipeOutput,
  RecipeStep,
  RecipeV1,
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
  Table,
  TextRun,
} from './api/results.ts';
export type { RecipeResult, RunRecipeFunction, RunRecipeOptions } from './api/run.ts';
