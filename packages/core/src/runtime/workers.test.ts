import { pageLabels, samplePdf } from '@pdfbastion/test-utils';
import { afterEach, describe, expect, it } from 'vitest';

import { configure, resetConfig } from '../config.ts';
import { isPdfBastionError } from '../errors.ts';
import { pdf } from '../pipeline.ts';
import { shutdownWorkerPool, workerPoolStats } from './run.ts';

afterEach(async () => {
  resetConfig();
  await shutdownWorkerPool();
});

async function code(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
    return 'resolved';
  } catch (error) {
    return isPdfBastionError(error) ? error.code : String(error);
  }
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

describe('worker pool (Node worker_threads)', () => {
  it('runs pipelines in a worker and keeps it warm', async () => {
    const main = await samplePdf({ pages: 3 });
    expect(await pageLabels(await pdf(main).reorder([3, 2, 1]).save())).toEqual(['p3', 'p2', 'p1']);
    expect(await workerPoolStats()).toEqual({ workers: 1, busy: 0, queued: 0 });
    await pdf(main).rotate({ degrees: 90 }).save();
    expect((await workerPoolStats())?.workers).toBe(1);
  });

  it('runs inline when workers are disabled', async () => {
    configure({ workers: { enabled: false } });
    await pdf(await samplePdf()).save();
    expect(await workerPoolStats()).toBeUndefined();
  });

  it('forwards progress and warnings from the worker', async () => {
    const one = await samplePdf({ pages: 1, fields: [{ name: 'name', page: 1 }] });
    const stages: string[] = [];
    const warnings: string[] = [];
    await pdf(one)
      .merge([one])
      .save({ onProgress: (p) => stages.push(p.stage), onWarning: (w) => warnings.push(w.code) });
    expect(stages).toContain('run');
    expect(stages.at(-1)).toBe('save');
    expect(warnings).toContain('FORM_FIELD_RENAMED');
  });

  it('transfers ArrayBuffer inputs and copies Uint8Array inputs', async () => {
    const bytes = await samplePdf({ pages: 1 });
    const buffer = bytes.slice().buffer;
    await pdf(buffer).save();
    expect(buffer.byteLength).toBe(0);
    await pdf(bytes).save();
    expect(bytes.byteLength).toBeGreaterThan(0);
  });

  it('keeps input file names for output naming', async () => {
    const file = new File([await samplePdf({ pages: 2 })], 'minutes.pdf');
    const parts = await pdf(file).split({ every: 1 }).saveAll();
    expect(parts.map((p) => p.name)).toEqual(['minutes-1.pdf', 'minutes-2.pdf']);
  });

  it('runs jobs in parallel up to workers.max and queues the rest', async () => {
    configure({ workers: { max: 2 } });
    const main = await samplePdf({ pages: 30 });
    const jobs = Array.from({ length: 5 }, () =>
      pdf(main).duplicate({ pages: 'all', copies: 3 }).save(),
    );
    await sleep(0);
    const during = await workerPoolStats();
    expect(during?.queued).toBeGreaterThan(0);
    const results = await Promise.all(jobs);
    expect(results).toHaveLength(5);
    expect((await workerPoolStats())?.workers).toBeLessThanOrEqual(2);
  });

  it('aborting a running job terminates its worker', async () => {
    const big = await samplePdf({ pages: 200 });
    const controller = new AbortController();
    const job = pdf(big)
      .duplicate({ pages: 'all', copies: 10 })
      .split({ every: 1 })
      .saveAll({
        signal: controller.signal,
        onProgress: (p) => {
          if (p.stage === 'run') controller.abort();
        },
      });
    expect(await code(job)).toBe('ABORTED');
    expect(await workerPoolStats()).toEqual({ workers: 0, busy: 0, queued: 0 });
    // The pool starts a fresh worker for the next job.
    expect(await pageLabels(await pdf(await samplePdf({ pages: 1 })).save())).toEqual(['p1']);
  });

  it('stops a job that exceeds limits.timeoutMs', async () => {
    configure({ limits: { timeoutMs: 1 } });
    const big = await samplePdf({ pages: 200 });
    expect(await code(pdf(big).duplicate({ pages: 'all', copies: 10 }).save())).toBe(
      'LIMIT_EXCEEDED',
    );
    expect((await workerPoolStats())?.busy).toBe(0);
  });

  it('terminates idle workers', async () => {
    configure({ workers: { idleTimeoutMs: 20 } });
    await pdf(await samplePdf({ pages: 1 })).save();
    expect((await workerPoolStats())?.workers).toBe(1);
    await sleep(200);
    expect((await workerPoolStats())?.workers).toBe(0);
  });

  it('reports errors from the worker as PdfBastionError', async () => {
    expect(await code(pdf(new TextEncoder().encode('nope')).save())).toBe('CORRUPT_FILE');
    expect(
      await code(
        pdf(await samplePdf())
          .extractPages([9])
          .save(),
      ),
    ).toBe('PAGE_OUT_OF_RANGE');
  });
});
