import { degrees, PDFDocument, PDFName, PDFRef } from '@cantoo/pdf-lib';
import { beforeAll, describe, expect, it } from 'vitest';

import { formPdf, latin1, textPdf } from './fixtures.ts';
import { qpdfWasmPathNode } from './node-assets.ts';
import { loadQpdf, type Qpdf } from './qpdf.ts';

let text: Uint8Array;
let form: Uint8Array;
let qpdf: Qpdf;

beforeAll(async () => {
  [text, form, qpdf] = await Promise.all([textPdf(), formPdf(), loadQpdf(qpdfWasmPathNode)]);
});

const pageWidths = (doc: PDFDocument): number[] =>
  doc.getPages().map((p) => Math.round(p.getWidth()));

describe('@cantoo/pdf-lib', () => {
  it('opens, edits metadata and saves', async () => {
    const doc = await PDFDocument.load(text);
    expect(doc.getTitle()).toBe('Spike fixture');
    doc.setTitle('Renamed');
    const reloaded = await PDFDocument.load(await doc.save());
    expect(reloaded.getTitle()).toBe('Renamed');
    expect(reloaded.getPageCount()).toBe(3);
  });

  it('merges, extracts, removes, reorders, rotates, duplicates and inserts blank pages', async () => {
    const a = await PDFDocument.load(text);
    const b = await PDFDocument.load(form);

    const merged = await PDFDocument.create();
    for (const src of [a, b]) {
      const pages = await merged.copyPages(src, src.getPageIndices());
      pages.forEach((p) => merged.addPage(p));
    }
    expect(merged.getPageCount()).toBe(4);

    merged.removePage(1); // pages: 1, 3, form
    const [dup] = await merged.copyPages(merged, [0]);
    if (!dup) throw new Error('copy failed');
    merged.insertPage(1, dup); // 1, 1', 3, form
    merged.getPage(2).setRotation(degrees(90));
    merged.insertPage(0, [200, 300]); // blank first
    expect(merged.getPageCount()).toBe(5);
    expect(merged.getPage(3).getRotation().angle).toBe(90);
    expect(pageWidths(merged)[0]).toBe(200);

    // reorder = copy pages in a new order into a new document
    const reordered = await PDFDocument.create();
    const order = [4, 0, 1, 2, 3];
    (await reordered.copyPages(merged, order)).forEach((p) => reordered.addPage(p));
    expect(pageWidths(reordered)[1]).toBe(200);
  });

  it('merging a form keeps the widgets but not the AcroForm field tree (limitation)', async () => {
    const merged = await PDFDocument.load(text);
    const src = await PDFDocument.load(form);
    (await merged.copyPages(src, [0])).forEach((p) => merged.addPage(p));
    const result = await PDFDocument.load(await merged.save());
    // Finding: copyPages brings the widget annotations, not /AcroForm /Fields. Merging forms
    // needs our own field-tree merge (with renaming of clashing names).
    expect(result.getForm().getFields()).toHaveLength(0);
    expect(result.getPage(3).node.Annots()?.size()).toBe(2);
  });

  it('fills and flattens an AcroForm', async () => {
    const doc = await PDFDocument.load(form);
    const fields = doc.getForm();
    fields.getTextField('fullName').setText('Ibrahim');
    fields.getCheckBox('agree').check();
    const filled = await PDFDocument.load(await doc.save());
    expect(filled.getForm().getTextField('fullName').getText()).toBe('Ibrahim');
    expect(filled.getForm().getCheckBox('agree').isChecked()).toBe(true);

    filled.getForm().flatten();
    const flat = await PDFDocument.load(await filled.save());
    expect(flat.getForm().getFields()).toHaveLength(0);
  });

  it('encrypts with AES-256 (V5/R6) and the result opens in qpdf with the password', async () => {
    const doc = await PDFDocument.load(text);
    doc.encrypt({
      userPassword: 'user',
      ownerPassword: 'owner',
      permissions: { printing: 'highResolution', copying: false },
    });
    const encrypted = await doc.save();
    expect(latin1(encrypted)).toMatch(/\/V 5/);
    expect(latin1(encrypted)).toMatch(/\/R 6/);

    const check = qpdf.run(['--password=user', '--check', '/enc.pdf'], { '/enc.pdf': encrypted });
    expect(check.code, check.stderr).toBe(0);
    expect(check.stdout).toMatch(/R = 6/);
  });

  it('opens AES-256, AES-128 and RC4 files with the password, and rejects a wrong one', async () => {
    for (const [global, flags] of [
      [[], ['--bits=256']],
      [[], ['--bits=128', '--use-aes=y']],
      [['--allow-weak-crypto'], ['--bits=128', '--use-aes=n']],
    ] as const) {
      const out = qpdf.run(
        [
          ...global,
          '/in.pdf',
          '--encrypt',
          '--user-password=u',
          '--owner-password=o',
          ...flags,
          '--',
          '/e.pdf',
        ],
        { '/in.pdf': text },
      );
      expect(out.code, out.stderr).toBe(0);
      const encrypted = out.read('/e.pdf');

      const doc = await PDFDocument.load(encrypted, { password: 'u' });
      expect(doc.getTitle(), flags.join(' ')).toBe('Spike fixture');
      await expect(PDFDocument.load(encrypted, { password: 'wrong' })).rejects.toThrow();
    }
  });

  it('saves a decrypted copy after opening with the password (unlock)', async () => {
    const out = qpdf.run(
      [
        '/in.pdf',
        '--encrypt',
        '--user-password=u',
        '--owner-password=o',
        '--bits=256',
        '--',
        '/e.pdf',
      ],
      { '/in.pdf': text },
    );
    const doc = await PDFDocument.load(out.read('/e.pdf'), { password: 'u' });
    const saved = await doc.save();
    // Finding recorded either way: does pdf-lib keep or drop encryption on save?
    const stillEncrypted = /\/Encrypt/.test(latin1(saved));
    expect(stillEncrypted).toBe(false);
    expect((await PDFDocument.load(saved)).getPageCount()).toBe(3);
  });

  it('writes incremental updates: original bytes + appended changes', async () => {
    const doc = await PDFDocument.load(text, { forIncrementalUpdate: true });
    const snapshot = doc.takeSnapshot();
    doc.setTitle('Incremental');
    // Finding: changes made in place on an existing object are NOT tracked automatically;
    // the modified object must be marked, or the update is empty.
    const info = doc.context.trailerInfo.Info;
    if (!(info instanceof PDFRef)) throw new Error('no Info dictionary reference');
    snapshot.markRefForSave(info);
    const update = await doc.saveIncremental(snapshot);
    // saveIncremental returns only the appended section; the file is original + update.
    const full = new Uint8Array(text.length + update.length);
    full.set(text);
    full.set(update, text.length);
    expect(latin1(update)).toMatch(/startxref/);
    const reloaded = await PDFDocument.load(full);
    expect(reloaded.getTitle()).toBe('Incremental');
    expect(reloaded.getPageCount()).toBe(3);
    const check = qpdf.run(['--check', '/inc.pdf'], { '/inc.pdf': full });
    expect(check.code, check.stderr).toBe(0);
  });

  it('exposes the catalog to remove JavaScript and embedded files (sanitize building blocks)', async () => {
    const doc = await PDFDocument.load(text);
    doc.catalog.set(
      PDFName.of('OpenAction'),
      doc.context.obj({ S: 'JavaScript', JS: 'app.alert(1)' }),
    );
    const withJs = await PDFDocument.load(await doc.save());
    expect(withJs.catalog.has(PDFName.of('OpenAction'))).toBe(true);
    withJs.catalog.delete(PDFName.of('OpenAction'));
    const clean = await withJs.save();
    expect(latin1(clean)).not.toMatch(/JavaScript/);
  });
});
