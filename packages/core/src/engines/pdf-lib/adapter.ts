/**
 * The pdf-lib engine (ADR 0002): page operations, metadata, info, saving.
 */
import { EncryptedPDFError, PDFDocument } from '@cantoo/pdf-lib';

import type { EngineOpenOptions, EngineSaveOptions } from '../../api/plugin.ts';
import { PdfBastionError } from '../../errors.ts';
import type { InfoCapableAdapter } from '../../runtime/execute.ts';
import { endsWithStream } from './cross-references.ts';
import type { PdfLibDocument } from './document.ts';
import { documentInfo, encryptionInfo } from './info.ts';
import { scanJavaScript } from './javascript.ts';
import { encryptStrings } from './encrypt-strings.ts';
import { collectGarbage } from './pages.ts';

function isWrongPassword(error: unknown): boolean {
  // pdf-lib: 'Password incorrect', or 'NEEDS PASSWORD' when an empty password is refused.
  return error instanceof Error && /password incorrect|needs password/i.test(error.message);
}

function corrupt(cause: unknown): PdfBastionError {
  return new PdfBastionError('CORRUPT_FILE', 'The file is not a readable PDF.', { cause });
}

async function load(
  bytes: Uint8Array,
  incremental: boolean,
  password?: string,
): Promise<PDFDocument> {
  return PDFDocument.load(bytes, {
    updateMetadata: false,
    ignoreEncryption: password === undefined,
    forIncrementalUpdate: incremental,
    ...(password === undefined ? {} : { password }),
  });
}

async function open(bytes: Uint8Array, options: EngineOpenOptions): Promise<PdfLibDocument> {
  const incremental = options.incremental === true;
  let probe: PDFDocument;
  try {
    probe = await load(bytes, incremental);
  } catch (cause) {
    throw corrupt(cause);
  }
  if (!probe.isEncrypted) {
    return {
      pdf: probe,
      encryption: null,
      incremental,
      ...(incremental ? { streamed: endsWithStream(bytes) } : {}),
      modificationDateSet: false,
    };
  }
  if (incremental) {
    throw new PdfBastionError(
      'UNSUPPORTED_FEATURE',
      'Incremental saving of encrypted documents is not supported.',
    );
  }
  const attempt = async (password: string): Promise<PDFDocument | undefined> => {
    try {
      const pdf = await load(bytes, false, password);
      // pdf-lib tries to decrypt cross-reference streams, which never are encrypted, and so loses
      // what their trailer says. Reading the file without a password got it right.
      const { trailerInfo } = pdf.context;
      const { Info: info, ID: id } = probe.context.trailerInfo;
      if (info) trailerInfo.Info ??= info;
      if (id) trailerInfo.ID ??= id;
      return pdf;
    } catch (cause) {
      if (isWrongPassword(cause)) return undefined;
      if (cause instanceof EncryptedPDFError) {
        throw new PdfBastionError(
          'ENCRYPTION_UNSUPPORTED',
          'This encryption method is not supported.',
          { cause },
        );
      }
      throw corrupt(cause);
    }
  };
  if (options.password === undefined) {
    const pdf = await attempt('');
    if (!pdf)
      throw new PdfBastionError(
        'PASSWORD_REQUIRED',
        'The document is encrypted: pass its password.',
      );
    return {
      pdf,
      encryption: encryptionInfo(probe.context, false),
      incremental,
      modificationDateSet: false,
    };
  }
  const pdf = await attempt(options.password);
  if (!pdf)
    throw new PdfBastionError('WRONG_PASSWORD', 'The password is not correct for this document.');
  const opensWithoutPassword = options.password === '' || (await attempt('')) !== undefined;
  return {
    pdf,
    encryption: encryptionInfo(probe.context, !opensWithoutPassword),
    incremental,
    modificationDateSet: false,
  };
}

async function save(doc: PdfLibDocument, options: EngineSaveOptions): Promise<Uint8Array> {
  const { pdf } = doc;
  if (!options.keepJavaScript && scanJavaScript(pdf, true)) options.onJavaScriptRemoved?.();
  if (!options.deterministic && !doc.modificationDateSet) pdf.setModificationDate(new Date());
  const incremental = options.incremental && doc.incremental;
  if (!incremental) {
    await pdf.flush();
    if (options.linearize) {
      const { linearize } = await import('./linearize.ts');
      if (pdf.getPageCount() === 0) pdf.addPage();
      return linearize(pdf);
    }
    collectGarbage(pdf);
    encryptStrings(pdf);
  }
  return pdf.save({
    useObjectStreams: !incremental || doc.streamed === true,
    rewrite: !incremental,
    updateFieldAppearances: false,
  });
}

/**
 * The number of pages. pdf-lib reads the list of pages on first need, and fails with errors of its
 * own when it is damaged: a caller gets `CORRUPT_FILE` instead. @internal
 */
export function countPages(pdf: PDFDocument): number {
  try {
    return pdf.getPageCount();
  } catch (cause) {
    throw new PdfBastionError(
      'CORRUPT_FILE',
      'The list of the pages of the file is damaged: repair() may rebuild it.',
      { cause },
    );
  }
}

/** @internal */
export const pdfLibAdapter: InfoCapableAdapter<PdfLibDocument> = {
  id: 'pdf-lib',
  open,
  save,
  pageCount: (doc) => countPages(doc.pdf),
  wasEncrypted: (doc) => doc.encryption !== null,
  close: () => {
    // pdf-lib documents are plain JavaScript objects: nothing to free.
  },
  create: async () => ({
    pdf: await PDFDocument.create({ updateMetadata: false }),
    encryption: null,
    incremental: false,
    modificationDateSet: false,
  }),
  info: documentInfo,
};
