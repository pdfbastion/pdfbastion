import { createMDX } from 'fumadocs-mdx/next';

/**
 * Static export (docs.pdfbastion.com, Cloudflare Pages in step 22): `next build` writes `out/`.
 *
 * @type {import('next').NextConfig}
 */
const config = {
  output: 'export',
  reactStrictMode: true,
  poweredByHeader: false,
  // Keep `next dev` from writing AGENTS.md files into the app.
  agentRules: false,
  experimental: { agentUpgrade: false },
};

// The macro API (`fumadocs-mdx/macro`, used by lib/source.ts) is compiled by this plugin.
const withMDX = createMDX();

export default withMDX(config);
