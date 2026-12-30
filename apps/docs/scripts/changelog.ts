/**
 * Generates the changelog page (content/docs/changelog.mdx): the released versions, from the
 * CHANGELOG.md of each package (written by Changesets on release), preceded by the changes waiting
 * in .changeset/. Run before every build; the output is not committed.
 */
import { readFile, readdir, writeFile } from 'node:fs/promises';

import { BUMPS, type Bump, type Change, changesToMdx, readChangelogs } from '../lib/changelog.ts';

const ROOT = new URL('../../../', import.meta.url);
const OUT = new URL('../content/docs/changelog.mdx', import.meta.url);

function parse(text: string): Change | null {
  const match = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(text.replaceAll('\r\n', '\n'));
  if (match === null) return null;
  const entries = [
    ...(match[1] ?? '').matchAll(/^['"]?([^'":]+)['"]?\s*:\s*(major|minor|patch)\s*$/gm),
  ];
  if (entries.length === 0) return null;
  const bumps = entries.map((e) => e[2] as Bump);
  return {
    packages: entries.map((e) => e[1] ?? '').sort(),
    bump: BUMPS.find((b) => bumps.includes(b)) ?? 'patch',
    summary: (match[2] ?? '').trim(),
  };
}

async function pending(): Promise<Change[]> {
  const dir = new URL('.changeset/', ROOT);
  const names = (await readdir(dir)).filter((n) => n.endsWith('.md') && n !== 'README.md').sort();
  const list = await Promise.all(
    names.map(async (n) => parse(await readFile(new URL(n, dir), 'utf8'))),
  );
  return list.filter((change): change is Change => change !== null);
}

/** The CHANGELOG.md of every package that has one. */
async function changelogs(): Promise<string[]> {
  const packages = new URL('packages/', ROOT);
  const files = await Promise.all(
    (await readdir(packages)).map((name) =>
      readFile(new URL(`${name}/CHANGELOG.md`, packages), 'utf8').catch(() => null),
    ),
  );
  return files.filter((file) => file !== null);
}

const changes = await pending();
const versions = readChangelogs(await changelogs());
await writeFile(
  OUT,
  [
    '---',
    'title: Changelog',
    'description: What changed in each version of the packages.',
    '---',
    '',
    'Every package is released with the same version number. Each change names the packages it is in;',
    'those in `@pdfbastion/core` and the plugins are in `pdfbastion` too, except `@pdfbastion/ocr`, `@pdfbastion/heic` and `@pdfbastion/tiff`.',
    '',
    ...(changes.length > 0 ? ['## Unreleased', '', ...changesToMdx(changes)] : []),
    ...versions.flatMap(({ version, changes: list }) => [
      `## ${version}`,
      '',
      ...changesToMdx(list),
    ]),
  ].join('\n'),
);
console.log(`Changelog: ${changes.length} pending changes, ${versions.length} released versions`);
