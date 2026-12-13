// @ts-check
import js from '@eslint/js';
import { defineConfig } from 'eslint/config';
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';
import prettier from 'eslint-config-prettier';
import globals from 'globals';
import tseslint from 'typescript-eslint';

import { noNetworkRules } from './tooling/eslint/no-network.js';

const DOCS_FILES = ['apps/docs/**/*.{ts,tsx}'];

/** Next.js configs, limited to the docs site (they would apply everywhere otherwise). */
const forNext = (/** @type {any[]} */ configs) =>
  configs.map((c) => (c.ignores && Object.keys(c).length === 1 ? c : { ...c, files: DOCS_FILES }));

export default defineConfig(
  {
    ignores: [
      '**/dist/',
      '**/coverage/',
      '**/.turbo/',
      '**/node_modules/',
      'examples/',
      'apps/docs/.next/',
      'apps/docs/out/',
      'apps/docs/next-env.d.ts',
      'apps/docs/.samples/',
      'apps/docs/test-results/',
      'apps/docs/playwright-report/',
    ],
  },
  {
    linterOptions: { reportUnusedDisableDirectives: 'error' },
  },
  js.configs.recommended,
  tseslint.configs.recommendedTypeChecked,
  {
    languageOptions: {
      globals: { ...globals.node },
      parserOptions: {
        projectService: {
          allowDefaultProject: ['packages/*/tsdown.config.ts'],
          // One small file per package: more than the default limit of 8.
          maximumDefaultProjectFileMatchCount_THIS_WILL_SLOW_DOWN_LINTING: 16,
        },
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      '@typescript-eslint/consistent-type-imports': 'error',
    },
  },
  {
    files: ['**/*.js', '**/*.mjs'],
    ...tseslint.configs.disableTypeChecked,
  },
  ...forNext(nextVitals),
  ...forNext(nextTs),
  {
    // The docs site: browser code and Next.js rules (English only, left to right).
    files: DOCS_FILES,
    languageOptions: { globals: { ...globals.browser } },
    settings: { next: { rootDir: 'apps/docs' } },
  },
  {
    // Type-level tests deliberately contain invalid calls under @ts-expect-error.
    files: ['**/*.test-d.ts'],
    rules: {
      '@typescript-eslint/no-unsafe-call': 'off',
      '@typescript-eslint/no-unsafe-member-access': 'off',
      '@typescript-eslint/no-unsafe-assignment': 'off',
    },
  },
  {
    // Published library code: browser + worker + Node, never any network.
    files: ['packages/*/src/**/*.ts'],
    ignores: ['packages/test-utils/**', '**/*.test.ts'],
    languageOptions: {
      globals: { ...globals.browser, ...globals.worker },
    },
    rules: noNetworkRules,
  },
  prettier,
);
