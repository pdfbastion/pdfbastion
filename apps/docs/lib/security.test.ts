import { describe, expect, it } from 'vitest';

import { contentSecurityPolicy, headersFile, headersFor } from './security.ts';
import { parseSite } from './site.ts';

describe('parseSite', () => {
  it('defaults to a local, non-indexable development build', () => {
    expect(parseSite({})).toEqual({
      env: 'development',
      url: 'http://localhost:3001',
      indexable: false,
    });
  });

  it('indexes production only, without a trailing slash in the URL', () => {
    expect(
      parseSite({
        NEXT_PUBLIC_ENV: 'production',
        NEXT_PUBLIC_SITE_URL: 'https://docs.pdfbastion.com/',
      }),
    ).toEqual({ env: 'production', url: 'https://docs.pdfbastion.com', indexable: true });
    expect(parseSite({ NEXT_PUBLIC_ENV: 'staging' }).indexable).toBe(false);
  });

  it('rejects an unknown environment and a non-https production URL', () => {
    expect(() => parseSite({ NEXT_PUBLIC_ENV: 'prod' })).toThrow();
    expect(() =>
      parseSite({
        NEXT_PUBLIC_ENV: 'production',
        NEXT_PUBLIC_SITE_URL: 'http://docs.pdfbastion.com',
      }),
    ).toThrow();
  });
});

describe('contentSecurityPolicy', () => {
  it('allows WebAssembly and our own workers, and no other origin', () => {
    const csp = contentSecurityPolicy('production');
    expect(csp).toContain("script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'");
    expect(csp).toContain("worker-src 'self' blob:");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain('upgrade-insecure-requests');
    expect(csp).not.toMatch(/https?:\/\//);
  });

  it('does not upgrade requests on localhost', () => {
    expect(contentSecurityPolicy('development')).not.toContain('upgrade-insecure-requests');
  });
});

describe('headersFile and headersFor', () => {
  it('sends noindex outside production only', () => {
    expect(headersFile('staging')).toContain('X-Robots-Tag: noindex, nofollow');
    expect(headersFile('production')).not.toContain('X-Robots-Tag');
    expect(headersFile('production')).toContain('Strict-Transport-Security');
    expect(headersFile('development')).not.toContain('Strict-Transport-Security');
  });

  it('gives every page the page headers and static files a long cache as well', () => {
    const file = headersFile('production');
    const page = Object.fromEntries(headersFor(file, '/docs/guides/redact'));
    expect(page['Content-Security-Policy']).toBe(contentSecurityPolicy('production'));
    expect(page['Cache-Control']).toBeUndefined();
    const asset = Object.fromEntries(headersFor(file, '/_next/static/chunks/main.js'));
    expect(asset['Cache-Control']).toBe('public, max-age=31536000, immutable');
    expect(asset['X-Content-Type-Options']).toBe('nosniff');
  });
});
