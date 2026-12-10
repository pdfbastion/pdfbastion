// @ts-check
import js from '@eslint/js';
import { defineConfig } from 'eslint/config';
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';
import prettier from 'eslint-config-prettier';
import globals from 'globals';
import tseslint from 'typescript-eslint';

import { logicalTailwind } from './tooling/eslint/logical-tailwind.js';
import { noNetworkRules } from './tooling/eslint/no-network.js';

const WEB_FILES = ['apps/web/**/*.{ts,tsx}'];

/** Next.js configs, limited to the website (they would apply everywhere otherwise). */
const forWeb = (/** @type {any[]} */ configs) =>
  configs.map((c) => (c.ignores && Object.keys(c).length === 1 ? c : { ...c, files: WEB_FILES }));

export default defineConfig(
  {
    ignores: [
      '**/dist/',
      '**/coverage/',
      '**/.turbo/',
      '**/node_modules/',
      'examples/',
      'apps/web/.next/',
      'apps/web/out/',
      'apps/web/next-env.d.ts',
      'apps/web/test-results/',
      'apps/web/playwright-report/',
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
  ...forWeb(nextVitals),
  ...forWeb(nextTs),
  {
    // The website: browser code, Next.js rules, logical (RTL-safe) Tailwind utilities.
    files: WEB_FILES,
    languageOptions: { globals: { ...globals.browser } },
    settings: { next: { rootDir: 'apps/web' } },
    plugins: { pdfbastion: { rules: { 'logical-tailwind': logicalTailwind } } },
    rules: { 'pdfbastion/logical-tailwind': 'error' },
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
