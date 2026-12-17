/**
 * Incremental saves list their objects as the file does: a table after a table, a stream after a
 * stream. Adobe Acrobat calls the signatures of a file that mixes them invalid.
 */
import { samplePdf } from '@pdfbastion/test-utils';
import { PDFDocument } from '@cantoo/pdf-lib';
import { describe, expect, it } from 'vitest';

import { pdf } from '../../index.ts';
import { endsWithStream } from './cross-references.ts';

const textOf = (bytes: Uint8Array): string =>
  Array.from(bytes, (byte) => String.fromCharCode(byte)).join('');

/** What each `startxref` of the file leads to. */
function kinds(bytes: Uint8Array): string[] {
  const text = textOf(bytes);
  return [...text.matchAll(/startxref\s+(\d+)/g)].map((match) =>
    text.startsWith('xref', Number(match[1])) ? 'table' : 'stream',
  );
}

const build = async (useObjectStreams: boolean): Promise<Uint8Array> =>
  (await PDFDocument.load(await samplePdf({ pages: 2 }))).save({ useObjectStreams });

describe('incremental saves', () => {
  it.each([
    ['table', false],
    ['stream', true],
  ])('add a %s to one', async (kind, useObjectStreams) => {
    let bytes = await build(useObjectStreams);
    const original = bytes;
    expect(endsWithStream(bytes)).toBe(useObjectStreams);
    for (const text of ['First', 'Second', 'Third']) {
      bytes = await pdf(bytes)
        .addText({ text, at: { x: 50, y: 300 } })
        .save({ incremental: true });
    }
    expect(kinds(bytes)).toEqual([kind, kind, kind, kind]);
    expect(bytes.subarray(0, original.length)).toEqual(original);
    const text = await pdf(bytes).toText();
    for (const added of ['First', 'Second', 'Third']) expect(text).toContain(added);
  });

  it('reads the kind of a file with bytes before its header, or without any list', async () => {
    const bytes = await build(true);
    const shifted = new Uint8Array(bytes.length + 10);
    shifted.fill(0x20, 0, 10);
    shifted.set(bytes, 10);
    expect(endsWithStream(shifted)).toBe(true);
    expect(endsWithStream(new Uint8Array(0))).toBe(false);
    expect(endsWithStream(bytes.subarray(0, 300))).toBe(false);
  });
});
