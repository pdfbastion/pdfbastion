/**
 * Sample PDFs generated on the fly with pdf-lib: no third-party file, nothing to license.
 */
import { PDFDocument, StandardFonts } from '@cantoo/pdf-lib';

export const SECRET = 'SECRET-12345';
export const EMAIL = 'jane.doe@example.com';
export const KEEP = 'Keep this line';

/** Text positions on page 1, in PDF user space (origin bottom-left), Helvetica 14. */
export const SECRET_BASELINE = { x: 72, y: 650 } as const;

/** 3 A4 pages; page 1 holds an email, a secret and a line that must survive redaction. */
export async function textPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle('Spike fixture');
  doc.setAuthor('PDF Bastion spikes');
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let n = 1; n <= 3; n++) {
    const page = doc.addPage([595.28, 841.89]);
    page.drawText(`Page ${n}`, { x: 72, y: 770, size: 14, font });
    if (n === 1) {
      page.drawText(`Contact: ${EMAIL}`, { x: 72, y: 700, size: 14, font });
      page.drawText(SECRET, { x: SECRET_BASELINE.x, y: SECRET_BASELINE.y, size: 14, font });
      page.drawText(KEEP, { x: 72, y: 600, size: 14, font });
    }
  }
  return doc.save({ useObjectStreams: false });
}

/** One page with an AcroForm: text field `fullName`, checkbox `agree`. */
export async function formPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595.28, 841.89]);
  const form = doc.getForm();
  form.createTextField('fullName').addToPage(page, { x: 72, y: 700, width: 300, height: 24 });
  form.createCheckBox('agree').addToPage(page, { x: 72, y: 650, width: 16, height: 16 });
  return doc.save();
}

/** Hex form of an ASCII string as pdf-lib writes it in content streams (`<5345…>`). */
export function pdfHex(text: string): string {
  return [...text].map((c) => c.charCodeAt(0).toString(16).padStart(2, '0').toUpperCase()).join('');
}

/**
 * Byte-exact Latin-1 view of PDF bytes (one char per byte), to search dictionaries and to
 * edit files as text. Not `TextDecoder('latin1')`: per WHATWG that is windows-1252, which
 * remaps 0x80–0x9F and corrupts binary streams on the way back.
 */
export function latin1(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    out += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return out;
}

const fromLatin1 = (text: string): Uint8Array => Uint8Array.from(text, (c) => c.charCodeAt(0));

/** Every xref entry points 7 bytes too far. */
export function shiftXrefOffsets(bytes: Uint8Array): Uint8Array {
  return fromLatin1(
    latin1(bytes).replace(
      /(\d{10}) 00000 n/g,
      (_m, n: string) => `${String(Number(n) + 7).padStart(10, '0')} 00000 n`,
    ),
  );
}

/** Common real-world damage: lost tail (interrupted download) or a wrong `startxref`. */
export function damagedFiles(): [string, (bytes: Uint8Array) => Uint8Array][] {
  return [
    [
      'a truncated tail (no xref, no trailer)',
      (bytes) => bytes.slice(0, latin1(bytes).lastIndexOf('xref')),
    ],
    [
      'a wrong startxref offset',
      (bytes) => fromLatin1(latin1(bytes).replace(/startxref\s+(\d+)/, 'startxref\n12345')),
    ],
  ];
}
