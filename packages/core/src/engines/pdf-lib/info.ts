/**
 * `info()`: a summary of a document read with pdf-lib.
 */
import type { PDFDict } from '@cantoo/pdf-lib';
import { PDFRef, type PDFContext, type PDFDocument, type PDFObject } from '@cantoo/pdf-lib';

import type { DocumentInfo, DocumentMetadata, PageInfo } from '../../api/results.ts';
import type { PdfLibDocument } from './document.ts';
import { scanJavaScript } from './javascript.ts';
import {
  arrayOf,
  dictOf,
  name,
  nameOf,
  nameTreeEntries,
  numberOf,
  walkFields,
  textOf,
} from './objects.ts';

/** @internal */
export function normalizedRotation(angle: number): 0 | 90 | 180 | 270 {
  const r = (((Math.round(angle / 90) * 90) % 360) + 360) % 360;
  return r as 0 | 90 | 180 | 270;
}

function pageInfo(pdf: PDFDocument): PageInfo[] {
  return pdf.getPages().map((page, index) => {
    const box = page.getCropBox();
    const rotation = normalizedRotation(page.getRotation().angle);
    const swap = rotation === 90 || rotation === 270;
    return {
      number: index + 1,
      width: Math.abs(swap ? box.height : box.width),
      height: Math.abs(swap ? box.width : box.height),
      rotation,
    };
  });
}

function headerVersion(bytes: Uint8Array): string {
  const head = String.fromCharCode(...bytes.subarray(0, Math.min(bytes.length, 1024)));
  return /%PDF-(\d\.\d)/.exec(head)?.[1] ?? '1.7';
}

function splitKeywords(value: string): string[] {
  const parts =
    value.includes(',') || value.includes(';') ? value.split(/[,;]/) : value.split(/\s+/);
  return parts.map((k) => k.trim()).filter((k) => k !== '');
}

function metadata(pdf: PDFDocument): DocumentMetadata {
  const out: { -readonly [K in keyof DocumentMetadata]: DocumentMetadata[K] } = {};
  const read = <T>(get: () => T | undefined): T | undefined => {
    try {
      return get();
    } catch {
      return undefined; // malformed entry (e.g. an unparsable date): reported as absent
    }
  };
  const title = read(() => pdf.getTitle());
  const author = read(() => pdf.getAuthor());
  const subject = read(() => pdf.getSubject());
  const keywords = read(() => pdf.getKeywords());
  const creator = read(() => pdf.getCreator());
  const producer = read(() => pdf.getProducer());
  const creationDate = read(() => pdf.getCreationDate());
  const modificationDate = read(() => pdf.getModificationDate());
  if (title !== undefined) out.title = title;
  if (author !== undefined) out.author = author;
  if (subject !== undefined) out.subject = subject;
  if (keywords !== undefined) out.keywords = splitKeywords(keywords);
  if (creator !== undefined) out.creator = creator;
  if (producer !== undefined) out.producer = producer;
  if (creationDate !== undefined) out.creationDate = creationDate;
  if (modificationDate !== undefined) out.modificationDate = modificationDate;
  const language = read(() => textOf(pdf.context, pdf.catalog.get(name('Lang'))));
  if (language !== undefined && language !== '') out.language = language;
  return out;
}

function form(
  pdf: PDFDocument,
): { fields: number; signatures: number; type: 'acroform' | 'xfa' } | null {
  const context = pdf.context;
  const acroForm = dictOf(context, pdf.catalog.get(name('AcroForm')));
  if (!acroForm) return null;
  let fields = 0;
  let signatures = 0;
  walkFields(context, arrayOf(context, acroForm.get(name('Fields'))), (node, _ref, terminal) => {
    if (!terminal) return;
    fields += 1;
    if (inheritedFieldType(context, node) === 'Sig' && node.has(name('V'))) signatures += 1;
  });
  return { fields, signatures, type: acroForm.has(name('XFA')) ? 'xfa' : 'acroform' };
}

function inheritedFieldType(context: PDFContext, node: PDFDict): string | undefined {
  let current: PDFDict | undefined = node;
  for (let depth = 0; current && depth < 64; depth += 1) {
    const type = nameOf(context, current.get(name('FT')));
    if (type) return type;
    current = dictOf(context, current.get(name('Parent')));
  }
  return undefined;
}

function attachmentCount(pdf: PDFDocument): number {
  const context = pdf.context;
  const names = dictOf(context, pdf.catalog.get(name('Names')));
  return nameTreeEntries(context, names?.get(name('EmbeddedFiles'))).length;
}

function fontName(raw: string): string {
  return /^[A-Z]{6}\+/.test(raw) ? raw.slice(7) : raw;
}

function fonts(pdf: PDFDocument): { name: string; embedded: boolean }[] {
  const context = pdf.context;
  const seen = new Set<string>();
  const visitedResources = new Set<PDFDict>();
  const out = new Map<string, boolean>();
  const isEmbedded = (font: PDFDict): boolean => {
    if (nameOf(context, font.get(name('Subtype'))) === 'Type3') return true;
    let descriptorHolder = font;
    if (nameOf(context, font.get(name('Subtype'))) === 'Type0') {
      const descendant = dictOf(
        context,
        arrayOf(context, font.get(name('DescendantFonts')))?.get(0),
      );
      if (descendant) descriptorHolder = descendant;
    }
    const descriptor = dictOf(context, descriptorHolder.get(name('FontDescriptor')));
    return ['FontFile', 'FontFile2', 'FontFile3'].some((k) => descriptor?.has(name(k)) === true);
  };
  const visitResources = (value: PDFObject | undefined, depth: number): void => {
    const resources = dictOf(context, value);
    if (!resources || visitedResources.has(resources) || depth > 16) return;
    visitedResources.add(resources);
    const fontDict = dictOf(context, resources.get(name('Font')));
    for (const [, fontValue] of fontDict?.entries() ?? []) {
      const id = fontValue instanceof PDFRef ? fontValue.toString() : undefined;
      if (id !== undefined && seen.has(id)) continue;
      if (id !== undefined) seen.add(id);
      const font = dictOf(context, fontValue);
      if (!font) continue;
      const base =
        nameOf(context, font.get(name('BaseFont'))) ??
        nameOf(context, font.get(name('Name'))) ??
        'Unnamed';
      const key = fontName(base);
      out.set(key, (out.get(key) ?? false) || isEmbedded(font));
      if (nameOf(context, font.get(name('Subtype'))) === 'Type3') {
        visitResources(font.get(name('Resources')), depth + 1);
      }
    }
    const xobjects = dictOf(context, resources.get(name('XObject')));
    for (const [, xobject] of xobjects?.entries() ?? []) {
      const dict = dictOf(context, xobject);
      if (dict && nameOf(context, dict.get(name('Subtype'))) === 'Form') {
        visitResources(dict.get(name('Resources')), depth + 1);
      }
    }
  };
  for (const page of pdf.getPages()) visitResources(page.node.Resources(), 0);
  return [...out].map(([fontKey, embedded]) => ({ name: fontKey, embedded }));
}

/** @internal */
export function documentInfo(doc: PdfLibDocument, bytes: Uint8Array): DocumentInfo {
  const pdf = doc.pdf;
  const pages = pageInfo(pdf);
  const formInfo = form(pdf);
  const catalogVersion = nameOf(pdf.context, pdf.catalog.get(name('Version')));
  const header = headerVersion(bytes);
  return {
    pageCount: pages.length,
    pages,
    byteLength: bytes.byteLength,
    pdfVersion: catalogVersion !== undefined && catalogVersion > header ? catalogVersion : header,
    encryption: doc.encryption,
    metadata: metadata(pdf),
    form: formInfo && { type: formInfo.type, fieldCount: formInfo.fields },
    signatureCount: formInfo?.signatures ?? 0,
    attachmentCount: attachmentCount(pdf),
    hasJavaScript: scanJavaScript(pdf, false),
    fonts: fonts(pdf),
  };
}

/** Encryption of a document as found in its (not yet decrypted) trailer. @internal */
export function encryptionInfo(
  context: PDFContext,
  hasUserPassword: boolean,
): NonNullable<DocumentInfo['encryption']> {
  const encrypt = dictOf(context, context.trailerInfo.Encrypt);
  const v = numberOf(context, encrypt?.get(name('V'))) ?? 0;
  const r = numberOf(context, encrypt?.get(name('R'))) ?? 0;
  const length = numberOf(context, encrypt?.get(name('Length'))) ?? 40;
  let algorithm: NonNullable<DocumentInfo['encryption']>['algorithm'] = 'unknown';
  if (v === 5 || r >= 5) algorithm = 'aes-256';
  else if (v === 4) {
    const filters = dictOf(context, encrypt?.get(name('CF')));
    const stdCf = dictOf(
      context,
      filters?.get(name(nameOf(context, encrypt?.get(name('StmF'))) ?? 'StdCF')),
    );
    const cfm = nameOf(context, stdCf?.get(name('CFM')));
    algorithm = cfm === 'AESV2' ? 'aes-128' : cfm === 'V2' ? 'rc4-128' : 'unknown';
  } else if (v === 1) algorithm = 'rc4-40';
  else if (v === 2) algorithm = length <= 40 ? 'rc4-40' : 'rc4-128';
  return { algorithm, hasUserPassword };
}
