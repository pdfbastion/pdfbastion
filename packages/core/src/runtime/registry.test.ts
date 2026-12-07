import { describe, expect, it } from 'vitest';

import type { PdfBastionPlugin } from '../api/plugin.ts';
import { isPdfBastionError } from '../errors.ts';
import { pdf } from '../pipeline.ts';
import { use } from './registry.ts';

function plugin(name: string, version: string, op: 'grayscale' | 'merge'): PdfBastionPlugin {
  return {
    name,
    version,
    operations: [
      {
        op,
        engine: 'pdf-lib',
        parse: (args) => args,
        load: () => Promise.resolve({ run: () => Promise.resolve() }),
      },
    ],
  };
}

describe('use', () => {
  it('registers a plugin once and refuses conflicting implementations', () => {
    const gray = plugin('@example/gray', '1.0.0', 'grayscale');
    use(gray);
    expect(() => {
      use(gray, plugin('@example/gray', '1.0.0', 'grayscale'));
    }).not.toThrow();
    for (const conflict of [
      plugin('@example/gray', '2.0.0', 'grayscale'),
      plugin('@example/other', '1.0.0', 'merge'),
    ]) {
      let error: unknown;
      try {
        use(conflict);
      } catch (caught) {
        error = caught;
      }
      expect(isPdfBastionError(error, 'INVALID_ARGUMENT')).toBe(true);
    }
    expect(() => {
      use({ name: 'broken' } as never);
    }).toThrow();
  });

  it('runs operations from registered plugins', async () => {
    const { samplePdf } = await import('@pdfbastion/test-utils');
    const out = await pdf(await samplePdf({ pages: 1 }))
      .grayscale()
      .save();
    expect(out.byteLength).toBeGreaterThan(0);
  });
});
