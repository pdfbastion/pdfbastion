// @ts-check
import js from '@eslint/js';
import { defineConfig } from 'eslint/config';
import prettier from 'eslint-config-prettier';
import globals from 'globals';
import tseslint from 'typescript-eslint';

import { noNetworkRules } from './tooling/eslint/no-network.js';

export default defineConfig(
  {
    ignores: ['**/dist/', '**/coverage/', '**/.turbo/', '**/node_modules/', 'examples/'],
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
    files: ['**/*.js'],
    ...tseslint.configs.disableTypeChecked,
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
