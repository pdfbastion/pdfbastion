import { defineConfig, type UserConfig } from 'tsdown';

/**
 * Shared build config for every published package: ESM + CJS, bundled `.d.ts`
 * (generated from `isolatedDeclarations`, no type-checker needed), neutral
 * platform so the same output runs in browsers, workers and Node.
 */
export function packageConfig(overrides: UserConfig = {}): UserConfig {
  return defineConfig({
    entry: ['src/index.ts'],
    format: ['esm', 'cjs'],
    platform: 'neutral',
    target: 'es2022',
    dts: true,
    sourcemap: true,
    clean: true,
    ...overrides,
  });
}
