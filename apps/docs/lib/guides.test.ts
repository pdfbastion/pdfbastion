import { readdir, readFile } from 'node:fs/promises';

import { describe, expect, it } from 'vitest';

const GUIDES = new URL('../content/docs/', import.meta.url);
const API = new URL('../../../packages/core/src/api/', import.meta.url);

/** Names of the methods declared in the interfaces of a file of the public API. */
async function methodsOf(file: string): Promise<string[]> {
  const source = await readFile(new URL(file, API), 'utf8');
  return [...source.matchAll(/^ {2}(\w+)\(/gm)].map((match) => match[1] ?? '');
}

async function pages(folder: string): Promise<string> {
  const url = new URL(`${folder}/`, GUIDES);
  const files = (await readdir(url)).filter((file) => file.endsWith('.mdx'));
  return (await Promise.all(files.map((file) => readFile(new URL(file, url), 'utf8')))).join('\n');
}

describe('guides', () => {
  it('show every method of pipelines and open documents', async () => {
    const methods = new Set([
      ...(await methodsOf('pipeline.ts')),
      ...(await methodsOf('document.ts')),
    ]);
    expect(methods.size).toBeGreaterThan(50);
    const text = (await Promise.all(['guides', 'concepts', 'getting-started'].map(pages))).join();
    const missing = [...methods].filter((name) => !new RegExp(`\\b${name}\\(`).test(text));
    expect(missing).toEqual([]);
  });
});
