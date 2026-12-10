import { fileURLToPath } from 'node:url';

import { defineProject } from 'vitest/config';

/** The docs site's unit tests (playground recipes and links, generators), in Node. */
export default defineProject({
  resolve: { alias: { '@': fileURLToPath(new URL('.', import.meta.url)) } },
  test: {
    name: 'docs',
    environment: 'node',
    include: ['{lib,scripts}/**/*.test.ts'],
  },
});
