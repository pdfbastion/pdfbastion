import { samplePdf } from '@pdfbastion/test-utils';
import { describe, expect, it } from 'vitest';

import { pdf } from './pipeline.ts';
import type { WarningCode } from './warnings.ts';

describe('JAVASCRIPT_REMOVED', () => {
  const scripted = (): Promise<Uint8Array<ArrayBuffer>> =>
    samplePdf({ pages: 3, javascript: true });

  async function warnings(
    run: (onWarning: (warning: { code: WarningCode; message: string }) => void) => unknown,
  ): Promise<{ code: WarningCode; message: string }[]> {
    const out: { code: WarningCode; message: string }[] = [];
    await run((warning) => out.push(warning));
    return out;
  }

  it('says that save() removed the JavaScript, and how to keep it', async () => {
    const input = await scripted();
    const found = await warnings((onWarning) =>
      pdf(input).rotate({ degrees: 90 }).save({ onWarning }),
    );
    expect(found.map(({ code }) => code)).toEqual(['JAVASCRIPT_REMOVED']);
    expect(found[0]?.message).toContain('keepJavaScript');
  });

  it('is removed when the last step runs on PDFium too', async () => {
    const input = await scripted();
    const repaired = await pdf(input).repair().save();
    expect((await pdf(repaired).info()).hasJavaScript).toBe(false);
    const kept = await pdf(input).repair().save({ keepJavaScript: true });
    expect((await pdf(kept).info()).hasJavaScript).toBe(true);
  });

  it('is given once for a split', async () => {
    const input = await scripted();
    const found = await warnings((onWarning) =>
      pdf(input).split({ every: 1 }).saveAll({ onWarning }),
    );
    expect(found.map(({ code }) => code)).toEqual(['JAVASCRIPT_REMOVED']);
  });

  it('is not given when nothing is lost', async () => {
    const input = await scripted();
    const plain = await samplePdf({ pages: 1 });
    expect(
      await warnings(async (onWarning) => {
        await pdf(input).save({ keepJavaScript: true, onWarning });
        await pdf(plain).save({ onWarning });
        await pdf(input).rotate({ degrees: 90 }).info({ onWarning });
        await pdf(input).rotate({ degrees: 90 }).toText({ onWarning });
      }),
    ).toEqual([]);
  });
});
