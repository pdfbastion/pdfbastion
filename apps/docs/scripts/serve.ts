/**
 * Serves the static export (out/) the way Cloudflare Pages will: `/docs/x` answers with
 * `docs/x.html`, unknown paths with 404.html, with the headers of `out/_headers` (security
 * headers, so the e2e tests run under the real CSP). For local checks and the e2e tests only.
 *
 *   node scripts/serve.ts [--port 3001]
 */
import { createReadStream } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';
import { parseArgs } from 'node:util';

import { headersFor } from '../lib/security.ts';

const ROOT = new URL('../out/', import.meta.url).pathname;
const { values } = parseArgs({ options: { port: { type: 'string', default: '3001' } } });
const port = Number(values.port);

const TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
  '.woff2': 'font/woff2',
};

async function file(path: string): Promise<string | null> {
  try {
    return (await stat(path)).isFile() ? path : null;
  } catch {
    return null;
  }
}

/** The file for a URL path: itself, then `.html`, then `index.html` in it. */
async function resolve(pathname: string): Promise<string | null> {
  const clean = normalize(decodeURIComponent(pathname)).replace(/^(\.\.[/\\])+/, '');
  const base = join(ROOT, clean);
  if (!base.startsWith(ROOT)) return null;
  return (
    (await file(base)) ??
    (await file(`${base.replace(/\/$/, '')}.html`)) ??
    (await file(join(base, 'index.html')))
  );
}

/** `out/_headers`, written by scripts/headers.ts after `next build` (empty if absent). */
const HEADERS = await readFile(join(ROOT, '_headers'), 'utf8').catch(() => '');

createServer((request, response) => {
  void (async () => {
    const { pathname } = new URL(request.url ?? '/', 'http://localhost');
    const found = await resolve(pathname);
    const path = found ?? join(ROOT, '404.html');
    response.writeHead(found === null ? 404 : 200, [
      ['content-type', TYPES[extname(path)] ?? 'application/octet-stream'],
      ...headersFor(HEADERS, pathname),
    ]);
    createReadStream(path).pipe(response);
  })();
}).listen(port, () => console.log(`Docs on http://localhost:${port}`));
