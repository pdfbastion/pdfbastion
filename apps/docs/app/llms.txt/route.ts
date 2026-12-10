import { llms } from 'fumadocs-core/source/llms';

import { DOCS_URL } from '@/lib/brand.ts';
import { source } from '@/lib/source.ts';

export const dynamic = 'force-static';

/** /llms.txt (spec §16): every docs page with its description, for coding assistants. */
export function GET(): Response {
  const index = llms(source, {
    renderUrl: (item) => new URL(item.url, DOCS_URL).href,
  }).index();
  // The page tree's root is titled "Docs": name the library and say what it is instead.
  const body = index.replace(
    /^# .*\n/,
    '# pdfbastion\n\n> Open-source (MIT) TypeScript library to merge, split, compress, redact, fill, sign and protect PDFs in the browser and Node.js, in workers, with no network calls. Runs every tool of https://pdfbastion.com.\n',
  );
  return new Response(body, { headers: { 'content-type': 'text/plain; charset=utf-8' } });
}
