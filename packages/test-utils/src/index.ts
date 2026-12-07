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
export { CORPUS, corpusUrl } from './corpus.ts';
export type { CorpusFile } from './corpus.ts';
