import type { MetadataRoute } from 'next';

import { source } from '@/lib/source.ts';
import { site } from '@/lib/site.ts';

// Written once at build time (static export): /sitemap.xml.
export const dynamic = 'force-static';

/** Every page of the docs, the home and the playground, with their absolute URLs. */
export default function sitemap(): MetadataRoute.Sitemap {
  const paths = ['/', '/playground', ...source.getPages().map((page) => page.url)];
  return [...new Set(paths)].map((path) => ({ url: `${site.url}${path === '/' ? '' : path}` }));
}
