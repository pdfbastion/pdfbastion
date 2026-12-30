/**
 * Values returned by terminal methods and the document API.
 */
import type { WarningCode } from '../warnings.ts';
import type { PageNumber } from './pages.ts';
import type { Rect } from './geometry.ts';

/** One file produced by `saveAll()` (split) or `extractImages()`. @public */
export interface OutputFile {
  /** File name with extension, e.g. `invoice-2.pdf`. */
  readonly name: string;
  readonly bytes: Uint8Array<ArrayBuffer>;
  readonly mimeType: string;
}

/** @public */
export type ImageFormat = 'png' | 'jpeg' | 'webp';

/** One rendered page. @public */
export interface RenderedPage {
  readonly page: PageNumber;
  readonly bytes: Uint8Array<ArrayBuffer>;
  readonly mimeType: `image/${ImageFormat}`;
  /** Pixels. */
  readonly width: number;
  readonly height: number;
}

/** A run of text with its position, from `toText({ withPositions: true })`. @public */
export interface TextRun {
  readonly page: PageNumber;
  readonly text: string;
  readonly area: Rect;
  /** Size as displayed, in points: scaled by the text matrix, never negative. */
  readonly fontSize: number;
}

/** A table found by `toTables()`. @public */
export interface Table {
  /** The page where it starts. */
  readonly page: PageNumber;
  /** The text of each cell, row by row. All rows have the same number of cells; empty ones are `''`. */
  readonly rows: readonly (readonly string[])[];
}

/** @public */
export interface PageInfo {
  readonly number: PageNumber;
  /** Displayed size in points (rotation applied). */
  readonly width: number;
  readonly height: number;
  readonly rotation: 0 | 90 | 180 | 270;
}

/** @public */
export interface DocumentMetadata {
  readonly title?: string;
  readonly author?: string;
  readonly subject?: string;
  readonly keywords?: readonly string[];
  readonly creator?: string;
  readonly producer?: string;
  readonly creationDate?: Date;
  readonly modificationDate?: Date;
  /** Main language of the document, such as `'fr'` or `'en-GB'`. */
  readonly language?: string;
}

/** Summary returned by `info()`. @public */
export interface DocumentInfo {
  readonly pageCount: number;
  readonly pages: readonly PageInfo[];
  /** Input size in bytes. */
  readonly byteLength: number;
  /** Header version, e.g. `'1.7'`. */
  readonly pdfVersion: string;
  readonly encryption: null | {
    readonly algorithm: 'rc4-40' | 'rc4-128' | 'aes-128' | 'aes-256' | 'unknown';
    readonly hasUserPassword: boolean;
  };
  readonly metadata: DocumentMetadata;
  readonly form: null | { readonly type: 'acroform' | 'xfa'; readonly fieldCount: number };
  readonly signatureCount: number;
  readonly attachmentCount: number;
  readonly hasJavaScript: boolean;
  readonly fonts: readonly { readonly name: string; readonly embedded: boolean }[];
}

/** Non-fatal problem reported during a run (e.g. text inside images cannot be redacted). @public */
export interface PdfBastionWarning {
  /** One of `WARNING_CODES`. */
  readonly code: WarningCode;
  readonly message: string;
  readonly page?: PageNumber;
}
