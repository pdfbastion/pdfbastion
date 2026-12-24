/**
 * `@pdfbastion/core/internal`: building blocks for the official plugins (`@pdfbastion/forms`…).
 * Not a public API: it changes without notice. Official packages are released together, at the
 * same version, so they always match.
 *
 * @packageDocumentation
 * @internal
 */
export { argsParser } from './recipe/schema.ts';
export { checkOptions, RUN_OPTIONS } from './recipe/explain.ts';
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
export { ocrSchemas } from './operations/ocr-schemas.ts';
export type { OcrArgs } from './operations/ocr-schemas.ts';
export { secureSchemas, signatureOptionsSchema } from './operations/secure-schemas.ts';
export { findPii, piiMatcher } from './runtime/pii.ts';
export { cutMatches, hasMatch, queryMatcher } from './runtime/text-pattern.ts';
export type { JsonPattern, TextMatcher } from './runtime/text-pattern.ts';
export type {
  SecureArgs,
  SecureArgsMap,
  SecureOp,
  SignatureOptions,
} from './operations/secure-schemas.ts';
export { openForSigning, openSignedFile, readFile } from './runtime/signed-file.ts';
export type { SignedFile } from './runtime/signed-file.ts';
export type { StoredSignature } from './engines/pdf-lib/reads.ts';
export type { AnnotationData } from './engines/pdf-lib/annotation-data.ts';
export { openAnnotationData, openInput } from './runtime/open-input.ts';
export type { OpenedInput, PageBitmap } from './runtime/open-input.ts';
export { heifFormat } from './runtime/heif.ts';
export { convertImages } from './runtime/convert-images.ts';
export { elements, escapeXml, parseXml, textContent } from './runtime/xml.ts';
export type { XmlElement } from './runtime/xml.ts';
export { resolvePages } from './runtime/pages.ts';

/** The addresses of the images of a Markdown text, for the command line. @internal */
export async function markdownImages(text: string): Promise<string[]> {
  const [{ parseMarkdown }, { imagesOf }] = await Promise.all([
    import('./engines/pdf-lib/text/markdown.ts'),
    import('./engines/pdf-lib/text/blocks.ts'),
  ]);
  return [...imagesOf(parseMarkdown(text).blocks)];
}

/** The addresses of the images of an SVG drawing, for the command line. @internal */
export async function svgImages(text: string): Promise<string[]> {
  const { imagesOfSvg, parseSvg } = await import('./engines/pdf-lib/svg/from-svg.ts');
  return [...imagesOfSvg(parseSvg(new TextEncoder().encode(text)))];
}
