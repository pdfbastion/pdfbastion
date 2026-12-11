import { ESLint, Linter } from 'eslint';
import globals from 'globals';
import tseslint from 'typescript-eslint';
import { describe, expect, it } from 'vitest';

import { noNetworkRules } from '../eslint/no-network.js';

const linter = new Linter({ configType: 'flat' });

function lint(code: string): string[] {
  return linter
    .verify(
      code,
      [
        {
          files: ['**/*.ts'],
          languageOptions: {
            parser: tseslint.parser,
            sourceType: 'module',
            globals: { ...globals.browser, ...globals.worker },
          },
          rules: noNetworkRules,
        },
      ],
      { filename: 'packages/core/src/sample.ts' },
    )
    .map((m) => m.ruleId ?? m.message);
}

describe('no-network lint rules', () => {
  it.each([
    ['fetch call', "await fetch('https://example.com');"],
    ['XMLHttpRequest', 'new XMLHttpRequest();'],
    ['WebSocket', "new WebSocket('wss://example.com');"],
    ['EventSource', "new EventSource('/events');"],
    ['WebTransport', "new WebTransport('https://example.com');"],
    ['RTCPeerConnection', 'new RTCPeerConnection();'],
    ['importScripts', "importScripts('https://cdn.example.com/x.js');"],
    ['globalThis.fetch', "globalThis.fetch('/x');"],
    ['window.fetch', "window.fetch('/x');"],
    ['self.fetch', "self.fetch('/x');"],
    ['sendBeacon', "navigator.sendBeacon('/collect', 'x');"],
    ['node:http import', "import http from 'node:http';"],
    ['https import', "import { request } from 'https';"],
    ['node:net import', "import net from 'node:net';"],
    ['dns import', "import dns from 'node:dns';"],
    ['undici import', "import { request } from 'undici';"],
    ['ws import', "import WebSocket from 'ws';"],
    ['remote dynamic import', "await import('https://cdn.example.com/mod.js');"],
    ['remote static import', "import x from 'https://cdn.example.com/mod.js';"],
    ['eval', "eval('1 + 1');"],
    ['new Function', "new Function('return 1');"],
    ['string setTimeout', "setTimeout('alert(1)', 10);"],
  ])('reports %s', (_label, code) => {
    expect(lint(code)).not.toHaveLength(0);
  });

  it.each([
    ['local dynamic import', "await import('./engine.js');"],
    ['Response used for stream conversion', 'await new Response(new Blob()).arrayBuffer();'],
    ['WebAssembly from bytes', 'await WebAssembly.instantiate(new Uint8Array(8));'],
    ['node:fs import', "import { readFile } from 'node:fs/promises';"],
    ['function setTimeout', 'setTimeout(() => {}, 10);'],
  ])('allows %s', (_label, code) => {
    expect(lint(code)).toEqual([]);
  });
});

describe('repository ESLint config', () => {
  const eslint = new ESLint({ cwd: new URL('../..', import.meta.url).pathname });
  const networkRule = 'no-restricted-globals';

  async function rulesFor(file: string): Promise<Record<string, unknown>> {
    const config = (await eslint.calculateConfigForFile(file)) as {
      rules?: Record<string, unknown>;
    };
    return config.rules ?? {};
  }

  it('applies the no-network rules to every published package source file', async () => {
    for (const pkg of ['core', 'forms', 'annotate', 'secure', 'optimize', 'cli', 'pdfbastion']) {
      expect(await rulesFor(`packages/${pkg}/src/index.ts`)).toHaveProperty(networkRule);
    }
  });

  it('does not apply them to tests and the private test-utils package', async () => {
    expect(await rulesFor('packages/core/src/index.test.ts')).not.toHaveProperty(networkRule);
    expect(await rulesFor('packages/test-utils/src/index.ts')).not.toHaveProperty(networkRule);
  });
});
