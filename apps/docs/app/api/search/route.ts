import { createFromSource } from 'fumadocs-core/search/server';

import { source } from '@/lib/source.ts';

// Exported once at build time as a static file; the search dialog downloads it.
export const revalidate = false;
export const { staticGET: GET } = createFromSource(source);
