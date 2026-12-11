import type { MetadataRoute } from 'next';

import { site } from '@/lib/site.ts';

// Written once at build time (static export): /robots.txt.
export const dynamic = 'force-static';

/** Every crawler is welcome in production (AI assistants included); nothing is indexed elsewhere. */
export default function robots(): MetadataRoute.Robots {
  if (!site.indexable) return { rules: { userAgent: '*', disallow: '/' } };
  return { rules: { userAgent: '*', allow: '/' }, sitemap: `${site.url}/sitemap.xml` };
}
