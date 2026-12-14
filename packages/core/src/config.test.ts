import { afterEach, describe, expect, it } from 'vitest';

import { configure, getConfig, resetConfig } from './config.ts';
import { isPdfBastionError } from './errors.ts';

afterEach(() => {
  resetConfig();
});

describe('configure', () => {
  it('merges partial configuration into the defaults', () => {
    configure({ limits: { maxPages: 10 } });
    configure({ workers: { enabled: false } });
    const config = getConfig();
    expect(config.limits.maxPages).toBe(10);
    expect(config.limits.maxInputBytes).toBe(500 * 1024 * 1024);
    expect(config.workers.enabled).toBe(false);
    expect(config.workers.max).toBeGreaterThanOrEqual(1);
  });

  it('gives a default back for an explicit undefined, and only for it', () => {
    configure({
      limits: { timeoutMs: 1000, maxPages: 10 },
      wasm: { baseUrl: '/wasm/', resolve: () => '/x.wasm' },
      workers: { enabled: false, idleTimeoutMs: 5 },
    });
    configure({
      limits: { timeoutMs: undefined },
      wasm: { resolve: undefined },
      workers: { enabled: undefined },
    });
    expect(getConfig()).toMatchObject({
      limits: { timeoutMs: undefined, maxPages: 10 },
      wasm: { baseUrl: '/wasm/', resolve: undefined },
      workers: { enabled: true, idleTimeoutMs: 5 },
    });
    configure({ limits: { maxPages: undefined } });
    expect(getConfig().limits.maxPages).toBe(5000);
  });

  it('rejects unknown keys and invalid values without changing anything', () => {
    for (const bad of [{ limits: { maxPages: 0 } }, { nope: true }, { wasm: { resolve: 'x' } }]) {
      let error: unknown;
      try {
        configure(bad as never);
      } catch (caught) {
        error = caught;
      }
      expect(isPdfBastionError(error, 'INVALID_ARGUMENT')).toBe(true);
    }
    expect(getConfig().limits.maxPages).toBe(5000);
  });
});
