/**
 * Writes `out/_headers` (Cloudflare Pages) after `next build`: security headers on every page,
 * noindex outside production, long cache on hashed static files. See lib/security.ts.
 */
import { writeFile } from 'node:fs/promises';

import { headersFile } from '../lib/security.ts';
import { site } from '../lib/site.ts';

await writeFile(new URL('../out/_headers', import.meta.url), headersFile(site.env));
console.log(
  `headers: out/_headers written (${site.env}${site.indexable ? ', indexable' : ', noindex'}).`,
);
