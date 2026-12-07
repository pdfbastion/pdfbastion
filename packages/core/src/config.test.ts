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
