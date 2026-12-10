import { defineConfig } from 'fumadocs-mdx/config';

/**
 * Code highlighting in the high-contrast GitHub themes: the default ones have comments, keywords
 * and parameters under 4.5:1 (WCAG AA), checked by e2e/docs.spec.ts.
 */
export default defineConfig({
  mdxOptions: {
    rehypeCodeOptions: {
      themes: { light: 'github-light-high-contrast', dark: 'github-dark-high-contrast' },
    },
  },
});
