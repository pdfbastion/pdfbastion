import type { SiteEnv } from './site.ts';

/**
 * HTTP headers of the docs (spec §14), written to `out/_headers` for Cloudflare Pages by
 * scripts/headers.ts and applied by scripts/serve.ts for the e2e tests.
 *
 * The pages are static, so per-request nonces are not an option, and Next.js writes its RSC
 * payload into inline <script> tags: script-src keeps 'unsafe-inline' for those. Everything else
 * is locked down: no third-party origin (the playground never sends a file anywhere), no plugins,
 * no <base> injection, no framing. 'wasm-unsafe-eval' is required by the PDF engines of the
 * playground (WebAssembly), which run in workers from our origin.
 */
export function contentSecurityPolicy(env: SiteEnv): string {
  const directives: Record<string, readonly string[]> = {
    'default-src': ["'self'"],
    'script-src': ["'self'", "'unsafe-inline'", "'wasm-unsafe-eval'"],
    'style-src': ["'self'", "'unsafe-inline'"],
    // Rendered pages and downloads of the playground are blob: URLs.
    'img-src': ["'self'", 'blob:', 'data:'],
    'font-src': ["'self'"],
    'connect-src': ["'self'", 'blob:', 'data:'],
    'worker-src': ["'self'", 'blob:'],
    'manifest-src': ["'self'"],
    'object-src': ["'none'"],
    'frame-src': ["'none'"],
    'base-uri': ["'none'"],
    'form-action': ["'self'"],
    'frame-ancestors': ["'none'"],
  };
  const policy = Object.entries(directives).map(([name, values]) => `${name} ${values.join(' ')}`);
  if (env !== 'development') policy.push('upgrade-insecure-requests');
  return policy.join('; ');
}

/** The headers of every page for a build environment; noindex outside production. */
export function pageHeaders(env: SiteEnv): ReadonlyArray<readonly [string, string]> {
  const headers: Array<readonly [string, string]> = [
    ['Content-Security-Policy', contentSecurityPolicy(env)],
    ['X-Content-Type-Options', 'nosniff'],
    ['Referrer-Policy', 'strict-origin-when-cross-origin'],
    ['X-Frame-Options', 'DENY'],
    ['Cross-Origin-Opener-Policy', 'same-origin'],
    [
      'Permissions-Policy',
      [
        'accelerometer=()',
        'autoplay=()',
        'camera=()',
        'display-capture=()',
        'geolocation=()',
        'gyroscope=()',
        'magnetometer=()',
        'microphone=()',
        'payment=()',
        'usb=()',
        'browsing-topics=()',
      ].join(', '),
    ],
  ];
  // Only over HTTPS: browsers ignore it on plain HTTP, and it must never pin localhost.
  if (env !== 'development') {
    headers.push(['Strict-Transport-Security', 'max-age=63072000; includeSubDomains']);
  }
  if (env !== 'production') headers.push(['X-Robots-Tag', 'noindex, nofollow']);
  return headers;
}

/**
 * The `_headers` file of Cloudflare Pages: every page gets the page headers; the files of
 * `/_next/static/` have hashed names and are cached for a year.
 */
export function headersFile(env: SiteEnv): string {
  const lines = ['/*', ...pageHeaders(env).map(([name, value]) => `  ${name}: ${value}`)];
  lines.push('', '/_next/static/*', '  Cache-Control: public, max-age=31536000, immutable');
  return `${lines.join('\n')}\n`;
}

/** Reads a `_headers` file: the headers of a path, in file order (later rules add to earlier). */
export function headersFor(file: string, pathname: string): Array<[string, string]> {
  const headers: Array<[string, string]> = [];
  let matches = false;
  for (const line of file.split('\n')) {
    if (line.trim() === '' || line.trimStart().startsWith('#')) continue;
    if (!/^\s/.test(line)) {
      const pattern = line.trim();
      matches = pattern.endsWith('*')
        ? pathname.startsWith(pattern.slice(0, -1))
        : pathname === pattern;
      continue;
    }
    if (!matches) continue;
    const colon = line.indexOf(':');
    if (colon !== -1) headers.push([line.slice(0, colon).trim(), line.slice(colon + 1).trim()]);
  }
  return headers;
}
