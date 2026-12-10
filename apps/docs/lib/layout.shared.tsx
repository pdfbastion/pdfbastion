import type { BaseLayoutProps } from 'fumadocs-ui/layouts/shared';

import { BRAND_NAME, GITHUB_URL } from './brand.ts';

/** Navigation shared by the home page and the docs. */
export function baseOptions(): BaseLayoutProps {
  return {
    nav: { title: `${BRAND_NAME} docs` },
    githubUrl: GITHUB_URL,
    links: [
      { text: 'Documentation', url: '/docs' },
      { text: 'Playground', url: '/playground' },
    ],
  };
}
