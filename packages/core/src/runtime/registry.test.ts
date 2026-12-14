import { describe, expect, it } from 'vitest';

import type { PdfBastionPlugin } from '../api/plugin.ts';
import { isPdfBastionError } from '../errors.ts';
import { pdf } from '../pipeline.ts';
import { corePlugin } from '../operations/core-plugin.ts';
import { use } from './registry.ts';

function plugin(name: string, version: string, op: 'compress' | 'merge'): PdfBastionPlugin {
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
    const gray = plugin('@example/gray', '1.0.0', 'compress');
    use(gray);
    expect(() => {
      use(gray, plugin('@example/gray', '1.0.0', 'compress'));
    }).not.toThrow();
    for (const conflict of [
      plugin('@example/gray', '2.0.0', 'compress'),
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

  it('refuses an official plugin of another version, and says what to install', () => {
    const { version } = corePlugin;
    // As a later version could be: not even the same shape.
    for (const other of [
      plugin('@pdfbastion/ocr', '0.0.1', 'compress'),
      { name: '@pdfbastion/ocr', version: '99.0.0' },
    ]) {
      let error: unknown;
      try {
        use(other as PdfBastionPlugin);
      } catch (caught) {
        error = caught;
      }
      expect(error).toMatchObject({
        code: 'INVALID_ARGUMENT',
        details: { plugin: '@pdfbastion/ocr', version: other.version, expected: version },
      });
      expect((error as Error).message).toBe(
        `@pdfbastion/ocr is at version ${other.version}, and the other PDF Bastion packages at ${version}: they must all have the same version. Install @pdfbastion/ocr@${version}, or update the others to ${other.version}.`,
      );
    }
  });

  it('runs operations from registered plugins', async () => {
    const { samplePdf } = await import('@pdfbastion/test-utils');
    const out = await pdf(await samplePdf({ pages: 1 }))
      .compress()
      .save();
    expect(out.byteLength).toBeGreaterThan(0);
  });

  it('runs a finishing phase on another engine, with the same arguments', async () => {
    const { samplePdf } = await import('@pdfbastion/test-utils');
    const calls: string[] = [];
    use({
      name: '@example/two-phases',
      version: '1.0.0',
      operations: [
        {
          op: 'redact',
          engine: 'pdfium',
          parse: (args) => args,
          load: () =>
            Promise.resolve({
              run: (ctx, args) => {
                calls.push(`${ctx.engine.id}:${JSON.stringify(args)}`);
                return Promise.resolve();
              },
            }),
          finish: {
            engine: 'pdf-lib',
            load: () =>
              Promise.resolve({
                run: (ctx, args) => {
                  calls.push(`${ctx.engine.id}:${JSON.stringify(args)}`);
                  return Promise.resolve();
                },
              }),
          },
        },
      ],
    });
    await pdf(await samplePdf({ pages: 1 }))
      .redact({ text: ['x'] })
      .redact({ text: ['y'] })
      .save();
    expect(calls).toEqual([
      'pdfium:{"text":["x"]}',
      'pdf-lib:{"text":["x"]}',
      'pdfium:{"text":["y"]}',
      'pdf-lib:{"text":["y"]}',
    ]);
  });
});
