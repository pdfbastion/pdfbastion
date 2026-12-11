import { z } from 'zod';

/** Where a build of the docs is meant to run: only production is indexed by search engines. */
export type SiteEnv = 'development' | 'staging' | 'production';

export interface Site {
  readonly env: SiteEnv;
  /** Absolute origin of the docs, without a trailing slash (canonical URLs, sitemap). */
  readonly url: string;
  /** Search engines may index the pages (production builds only). */
  readonly indexable: boolean;
}

const SCHEMA = z
  .object({
    NEXT_PUBLIC_ENV: z.enum(['development', 'staging', 'production']).default('development'),
    NEXT_PUBLIC_SITE_URL: z.url().default('http://localhost:3001'),
  })
  .refine(
    (vars) =>
      vars.NEXT_PUBLIC_ENV !== 'production' || vars.NEXT_PUBLIC_SITE_URL.startsWith('https://'),
    {
      message: 'NEXT_PUBLIC_SITE_URL must be an https:// URL in production',
      path: ['NEXT_PUBLIC_SITE_URL'],
    },
  );

/**
 * Reads the build settings of the docs (spec §19). Fails the build on an invalid value rather
 * than deploying pages with wrong canonical URLs or the wrong indexing rule.
 */
export function parseSite(vars: Readonly<Record<string, string | undefined>>): Site {
  const parsed = SCHEMA.parse({
    NEXT_PUBLIC_ENV: vars['NEXT_PUBLIC_ENV'] || undefined,
    NEXT_PUBLIC_SITE_URL: vars['NEXT_PUBLIC_SITE_URL'] || undefined,
  });
  return {
    env: parsed.NEXT_PUBLIC_ENV,
    url: parsed.NEXT_PUBLIC_SITE_URL.replace(/\/+$/, ''),
    indexable: parsed.NEXT_PUBLIC_ENV === 'production',
  };
}

/** The settings of this build. */
export const site: Site = parseSite({
  NEXT_PUBLIC_ENV: process.env['NEXT_PUBLIC_ENV'],
  NEXT_PUBLIC_SITE_URL: process.env['NEXT_PUBLIC_SITE_URL'],
});
