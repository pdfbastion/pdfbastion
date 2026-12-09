/**
 * `@pdfbastion/core/internal/pdf-lib`: the pdf-lib engine's document handle and drawing kit, for
 * the official plugins' implementations (loaded lazily by them). Not a public API: it changes
 * without notice; official packages are released together, at the same version.
 *
 * @packageDocumentation
 * @internal
 */
export type { PdfLibDocument } from './engines/pdf-lib/document.ts';
export {
  anchorAlign,
  anchorBox,
  AppearanceCanvas,
  Canvas,
  assertDrawable,
  containSize,
  drawImageBox,
  drawTextBlock,
  layoutText,
  loadFont,
  PageCanvas,
  pageFrame,
  pdfColor,
  toUserSpace,
  userBounds,
} from './engines/pdf-lib/draw.ts';
export type {
  JsonFont,
  LoadedFont,
  Matrix,
  PageFrame,
  TextBlock,
  TextPlacement,
  UserRect,
} from './engines/pdf-lib/draw.ts';
export { embedImageInput } from './engines/pdf-lib/images.ts';
export type { EmbeddedImage, ImageSource } from './engines/pdf-lib/images.ts';
export { pageIndex, resolvePages } from './runtime/pages.ts';
