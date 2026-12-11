import { beforeAll, describe, expect, it } from 'vitest';

import { damagedFiles, latin1, shiftXrefOffsets, textPdf } from './fixtures.ts';
import { qpdfWasmPathNode } from './node-assets.ts';
import { loadQpdf, type Qpdf } from './qpdf.ts';

let qpdf: Qpdf;
let input: Uint8Array;

beforeAll(async () => {
  qpdf = await loadQpdf(qpdfWasmPathNode);
  input = await textPdf();
});

describe('qpdf (WASM, Node)', () => {
  it('reports its version and crypto provider, and can run several commands', () => {
    const version = qpdf.run(['--version']);
    expect(version.code).toBe(0);
    expect(version.stdout).toMatch(/version 12\.\d+\.\d+/);
    const crypto = qpdf.run(['--show-crypto']);
    expect(crypto.code).toBe(0);
    expect(crypto.stdout.trim().split('\n')).toEqual(['native']);
  });

  it('encrypts with AES-256 (R6) and decrypts with the known password only', () => {
    const enc = qpdf.run(
      [
        '/in.pdf',
        '--encrypt',
        '--user-password=user',
        '--owner-password=owner',
        '--bits=256',
        '--',
        '/enc.pdf',
      ],
      { '/in.pdf': input },
    );
    expect(enc.code, enc.stderr).toBe(0);
    const encrypted = enc.read('/enc.pdf');
    expect(latin1(encrypted)).toMatch(/\/R 6/);

    const show = qpdf.run(['--password=user', '--show-encryption', '/enc.pdf']);
    expect(show.stdout).toMatch(/R = 6/);
    expect(show.stdout).toMatch(/AESv3/);

    const wrong = qpdf.run(['--password=nope', '--decrypt', '/enc.pdf', '/x.pdf']);
    expect(wrong.code).toBe(2);
    expect(wrong.stderr).toMatch(/invalid password/);

    const dec = qpdf.run(['--password=user', '--decrypt', '/enc.pdf', '/dec.pdf']);
    expect(dec.code, dec.stderr).toBe(0);
    expect(latin1(dec.read('/dec.pdf'))).not.toMatch(/\/Encrypt/);
  });

  it.each([
    // RC4 needs the global --allow-weak-crypto, outside the --encrypt … -- block.
    ['RC4 40-bit', ['--allow-weak-crypto'], ['--bits=40'], /R = 2/],
    ['RC4 128-bit', ['--allow-weak-crypto'], ['--bits=128', '--use-aes=n'], /R = 3/],
    ['AES-128', [], ['--bits=128', '--use-aes=y'], /R = 4/],
  ])('produces %s files for the encrypted test corpus', (_label, global, flags, revision) => {
    const out = qpdf.run(
      [
        ...global,
        '/in.pdf',
        '--encrypt',
        '--user-password=u',
        '--owner-password=o',
        ...flags,
        '--',
        '/weak.pdf',
      ],
      { '/in.pdf': input },
    );
    expect(out.code, out.stderr).toBe(0);
    expect(qpdf.run(['--password=u', '--show-encryption', '/weak.pdf']).stdout).toMatch(revision);
  });

  it('linearizes', () => {
    const out = qpdf.run(['/in.pdf', '--linearize', '/lin.pdf'], { '/in.pdf': input });
    expect(out.code, out.stderr).toBe(0);
    const check = qpdf.run(['--check-linearization', '/lin.pdf']);
    expect(check.code, check.stdout + check.stderr).toBe(0);
    expect(check.stdout).toMatch(/no linearization errors/);
  });

  // Finding: this WASM build does not reconstruct damaged files (native qpdf does). The errors
  // below are the ones native qpdf downgrades to warnings before rebuilding the xref table.
  // PDFium repairs these files instead (see pdfium.spike.test.ts). If an upgrade makes these
  // tests fail, qpdf repair started working: revisit docs/engines.md.
  it.each([
    ...damagedFiles(),
    ['xref entries pointing at wrong offsets', shiftXrefOffsets] as const,
  ])('cannot repair a file with %s (limitation)', (_label, damage) => {
    const out = qpdf.run(['/broken.pdf', '/fixed.pdf'], { '/broken.pdf': damage(input) });
    expect(out.code).toBe(2);
    expect(out.stderr).toMatch(/can't find startxref|expected n n obj/);
  });

  it('generates object streams (size optimization)', () => {
    const out = qpdf.run(
      [
        '/in.pdf',
        '--object-streams=generate',
        '--compress-streams=y',
        '--recompress-flate',
        '/small.pdf',
      ],
      { '/in.pdf': input },
    );
    expect(out.code, out.stderr).toBe(0);
    expect(out.read('/small.pdf').length).toBeLessThan(input.length);
  });
});
