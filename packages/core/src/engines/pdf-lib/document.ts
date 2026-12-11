/**
 * The pdf-lib engine's document handle.
 */
import type { PDFDocument } from '@cantoo/pdf-lib';

import type { DocumentInfo } from '../../api/results.ts';

/** @internal */
export interface PdfLibDocument {
  readonly pdf: PDFDocument;
  /** Encryption of the input file, read before decryption. */
  readonly encryption: DocumentInfo['encryption'];
  /** Opened with `forIncrementalUpdate`: saved as an update appended to the input. */
  readonly incremental: boolean;
  /** Set when a step wrote the modification date itself. */
  modificationDateSet: boolean;
}
