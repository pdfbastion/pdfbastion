/**
 * Runs in Chromium (Playwright) against the built package (`dist/`), as an application would
 * load it: the worker is started from `new URL('./worker.js', import.meta.url)`.
 */
import { samplePdf } from '@pdfbastion/test-utils';
import { beforeAll, describe, expect, it } from 'vitest';

import type * as Core from '../index.ts';

let core: typeof Core;
const workers: string[] = [];

beforeAll(async () => {
  // Record the workers the library starts, to prove jobs do not run on this thread.
  const NativeWorker = globalThis.Worker;
  globalThis.Worker = class extends NativeWorker {
    constructor(url: string | URL, options?: WorkerOptions) {
      super(url, options);
      workers.push(String(url));
    }
  };
  const entry = new URL('../../dist/index.js', import.meta.url).href;
  core = (await import(/* @vite-ignore */ entry)) as typeof Core;
});

/** Longest delay between two timer ticks on the main thread while `work` runs. */
async function longestPause(work: () => Promise<unknown>): Promise<number> {
  let last = performance.now();
  let longest = 0;
  const timer = setInterval(() => {
    const now = performance.now();
    longest = Math.max(longest, now - last);
    last = now;
  }, 5);
  try {
    await work();
  } finally {
    clearInterval(timer);
  }
  return Math.max(longest, performance.now() - last);
}

describe('workers in the browser', () => {
  it('never blocks the main thread during a heavy job', async () => {
    const big = await samplePdf({ pages: 300 });
    // Warm up: the first job also starts the worker and loads pdf-lib in it.
    await core.pdf(big).extractPages([1]).save();
    let parts = 0;
    const pause = await longestPause(async () => {
      const files = await core
        .pdf(big)
        .duplicate({ pages: 'all', copies: 2 })
        .rotate({ degrees: 90 })
        .split({ every: 50 })
        .saveAll();
      parts = files.length;
    });
    expect(parts).toBe(18);
    expect(pause).toBeLessThan(100);
    expect(workers.length).toBeGreaterThan(0);
    expect(workers.every((url) => url.includes('worker.js'))).toBe(true);
  });

  it('aborts a running job and keeps working afterwards', async () => {
    const big = await samplePdf({ pages: 300 });
    const controller = new AbortController();
    const started = performance.now();
    const outcome = await core
      .pdf(big)
      .duplicate({ pages: 'all', copies: 5 })
      .save({
        signal: controller.signal,
        onProgress: (p) => {
          if (p.stage === 'run') controller.abort();
        },
      })
      .then(
        () => 'resolved',
        (error: unknown) => (core.isPdfBastionError(error) ? error.code : 'other'),
      );
    expect(outcome).toBe('ABORTED');
    const before = workers.length;
    expect(performance.now() - started).toBeLessThan(5_000);
    const info = await core.pdf(await samplePdf({ pages: 2 })).info();
    expect(info.pageCount).toBe(2);
    // The aborted job's worker was terminated: the next job needed a new one.
    expect(workers.length).toBe(before + 1);
  });

  it('transfers result bytes back from the worker', async () => {
    const out = await core
      .pdf(await samplePdf({ pages: 2 }))
      .reorder([2, 1])
      .save();
    expect(out).toBeInstanceOf(Uint8Array);
    expect(new TextDecoder().decode(out.subarray(0, 5))).toBe('%PDF-');
  });
});
