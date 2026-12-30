/**
 * `@pdfbastion/core/internal/pdf-lib`: the pdf-lib engine's document handle, drawing kit and
 * image codecs, for the official plugins' implementations (loaded lazily by them). Not a public
 * API: it changes without notice; official packages are released together, at the same version.
 *
 * @packageDocumentation
 * @internal
 */
export { readPageAnnotations } from './engines/pdf-lib/annotation-data.ts';
export type { AnnotationData, ReadAnnotation } from './engines/pdf-lib/annotation-data.ts';
export {
  annotationId,
  annotsOf,
  pageAnnotations,
  typeName,
} from './engines/pdf-lib/annotations.ts';
export type { PageAnnotation } from './engines/pdf-lib/annotations.ts';
export type { PdfLibDocument } from './engines/pdf-lib/document.ts';
export {
  anchorAlign,
  anchorBox,
  appearancePlacement,
  AppearanceCanvas,
  Canvas,
  assertDrawable,
  containSize,
  drawImageBox,
  drawTextBlock,
  layoutText,
  loadFont,
  multiply,
  PageCanvas,
  pageFrame,
  pdfColor,
  toPublicRect,
  toUserSpace,
  userBounds,
} from './engines/pdf-lib/draw.ts';
export type {
  DrawingContext,
  JsonFont,
  LoadedFont,
  Matrix,
  PageFrame,
  TextBlock,
  TextPlacement,
  UserRect,
} from './engines/pdf-lib/draw.ts';
export {
  assertNewName,
  createSignatureField,
  raiseSignatureFlags,
  signatureDrawer,
} from './engines/pdf-lib/signature.ts';
export { embedImageInput } from './engines/pdf-lib/images.ts';
export { layerStates } from './engines/pdf-lib/layers.ts';
export { scanJavaScript } from './engines/pdf-lib/javascript.ts';
export {
  arrayOf,
  dictOf,
  name,
  nameOf,
  nameTreeEntries,
  numberOf,
  pageFinder,
  resolve,
  walkFields,
} from './engines/pdf-lib/objects.ts';
export { collectGarbage } from './engines/pdf-lib/pages.ts';
export {
  pageContentBytes,
  pageStreams,
  scanContent,
  streamBytes,
} from './engines/pdf-lib/content-stream.ts';
export type { ContentOperator, Operand } from './engines/pdf-lib/content-stream.ts';
export { decodeJpeg, encodeImage, encodeJpeg } from './engines/image/codecs.ts';
export { encodeBlackAndWhite } from './engines/image/png.ts';
export type { RgbaImage } from './engines/image/codecs.ts';
export type { EmbeddedImage, ImageSource } from './engines/pdf-lib/images.ts';
export { pageIndex, resolvePages } from './runtime/pages.ts';
