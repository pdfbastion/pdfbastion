/**
 * Internal test helpers (sample PDFs, assertions). Consumed from source by Vitest, never built
 * nor published.
 *
 * @packageDocumentation
 */
export {
  encryptedPdf,
  loadPdf,
  pageLabels,
  renderTestPdf,
  samplePdf,
  withExifOrientation,
} from './pdfs.ts';
export type { SamplePdfOptions } from './pdfs.ts';
export { CORPUS, corpusUrl, HIDDEN_LAYER_TEXT, PERSONAL_DATA, REDACTION } from './corpus.ts';
export type { CorpusFile } from './corpus.ts';
export { testFont } from './font.ts';
export { pageContent, shownText } from './content.ts';
export { languageUrl } from './languages.ts';
