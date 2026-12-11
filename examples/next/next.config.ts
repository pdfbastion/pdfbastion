import type { NextConfig } from 'next';

const config: NextConfig = {
  // Keep `next dev` from writing AGENTS.md files into the example.
  agentRules: false,
  experimental: { agentUpgrade: false },
};

export default config;
