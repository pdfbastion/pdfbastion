import { playwright } from '@vitest/browser-playwright';
import { defineConfig } from 'vitest/config';

const WASM_PACKAGES = [
  '@embedpdf/pdfium',
  '@jsquash/png',
  '@jsquash/jpeg',
  '@jsquash/webp',
  'tesseract-wasm',
  'libheif-js',
  '@imgalchemy/core',
];

export default defineConfig({
  test: {
    passWithNoTests: false,
    projects: [
      // The docs site's unit tests (apps/docs/vitest.config.ts).
      'apps/docs/vitest.config.ts',
      {
        test: {
          name: 'unit',
          include: ['packages/*/src/**/*.test.ts', 'tooling/**/*.test.ts'],
          exclude: ['**/*.browser.test.ts'],
          environment: 'node',
          // Real PDF engines: a test that takes 100 ms locally can take 5 s on a busy CI runner.
          testTimeout: 30_000,
        },
      },
      {
        // Engine capability spikes (step 3): real WASM engines, slower.
        test: {
          name: 'spikes',
          include: ['spikes/*/src/**/*.spike.test.ts'],
          exclude: ['**/browser/**'],
          environment: 'node',
          testTimeout: 60_000,
        },
      },
      {
        // Packages in a real browser, against their build output (`dist/`).
        // Engines load their WASM with `new URL('x.wasm', import.meta.url)`: Vite must serve them
        // from their package, not pre-bundle them (the same setting applications need).
        // fontkit is imported lazily, only when a font file is embedded: discovered mid-run, it
        // would make Vite re-optimize and reload the tests running at that moment.
        optimizeDeps: { exclude: WASM_PACKAGES, include: ['@cantoo/fontkit'] },
        // Vite refuses to give certificates and keys to a page. Those of `test-corpus/signers` are
        // public and made for these tests; the rest of its list stays.
        server: {
          fs: { deny: ['.env', '.env.*', '*.{crt,key,pfx,cer,der}', '.npmrc', '**/.git/**'] },
        },
        test: {
          name: 'browser',
          include: ['packages/*/src/**/*.browser.test.ts'],
          testTimeout: 60_000,
          browser: {
            enabled: true,
            headless: true,
            provider: playwright(),
            instances: [{ browser: 'chromium' }, { browser: 'firefox' }, { browser: 'webkit' }],
          },
        },
      },
      {
        test: {
          name: 'spikes-browser',
          include: ['spikes/*/src/browser/**/*.spike.test.ts'],
          testTimeout: 60_000,
          browser: {
            enabled: true,
            headless: true,
            provider: playwright(),
            instances: [{ browser: 'chromium' }],
          },
        },
      },
    ],
  },
});
