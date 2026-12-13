/**
 * pdf-lib encrypts the streams of a document, object streams included, but not the strings of the
 * objects it writes outside of them. This encrypts those, before the document is saved.
 */
import {
  PDFArray,
  PDFCatalog,
  type PDFContext,
  PDFDict,
  type PDFDocument,
  PDFHexString,
  type PDFObject,
  PDFPageLeaf,
  PDFPageTree,
  type PDFRef,
  PDFStream,
  PDFString,
} from '@cantoo/pdf-lib';

import { name, nameOf } from './objects.ts';

type Encrypt = (bytes: Uint8Array) => Uint8Array;

function encrypted(context: PDFContext, object: PDFObject, encrypt: Encrypt): PDFObject {
  if (object instanceof PDFString || object instanceof PDFHexString) {
    const bytes = encrypt(object.asBytes());
    return PDFHexString.of(
      Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join(''),
    );
  }
  // Copies: the same array or dictionary may be in several objects, each with its own key.
  if (object instanceof PDFArray) {
    const copy = PDFArray.withContext(context);
    for (const item of object.asArray()) copy.push(encrypted(context, item, encrypt));
    return copy;
  }
  if (object instanceof PDFDict) {
    const copy = PDFDict.withContext(context);
    for (const [key, value] of object.entries()) copy.set(key, encrypted(context, value, encrypt));
    return copy;
  }
  return object;
}

/** Whether pdf-lib writes the object as is, instead of in an object stream (`PDFStreamWriter`). */
function writtenAlone(pdf: PDFDocument, ref: PDFRef, object: PDFObject): boolean {
  return (
    object instanceof PDFStream ||
    object instanceof PDFCatalog ||
    object instanceof PDFPageTree ||
    object instanceof PDFPageLeaf ||
    ref.generationNumber !== 0 ||
    (object instanceof PDFDict && nameOf(pdf.context, object.get(name('Type'))) === 'Sig')
  );
}

/** Call once, right before saving with object streams. @internal */
export function encryptStrings(pdf: PDFDocument): void {
  const { context } = pdf;
  const { security } = context;
  if (!security) return;
  for (const [ref, object] of context.enumerateIndirectObjects()) {
    if (ref === context.trailerInfo.Encrypt || !writtenAlone(pdf, ref, object)) continue;
    const encrypt = security.getEncryptFn(ref.objectNumber, ref.generationNumber);
    const dict = object instanceof PDFStream ? object.dict : object;
    if (!(dict instanceof PDFDict)) {
      context.assign(ref, encrypted(context, object, encrypt));
      continue;
    }
    const signature = nameOf(context, dict.get(name('Type'))) === 'Sig';
    for (const [key, value] of dict.entries()) {
      // The value of a signature is never encrypted.
      if (signature && key === name('Contents')) continue;
      dict.set(key, encrypted(context, value, encrypt));
    }
  }
}
