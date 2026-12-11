/**
 * Generates the changelog page (content/docs/changelog.mdx): the released versions from the
 * `pdfbastion` package's CHANGELOG.md (written by Changesets on release), preceded by the changes
 * waiting in .changeset/. Run before every build; the output is not committed.
 */
import { readFile, readdir, writeFile } from 'node:fs/promises';

const ROOT = new URL('../../../', import.meta.url);
const OUT = new URL('../content/docs/changelog.mdx', import.meta.url);

/** A pending changeset: its packages and bump types, and its summary. */
interface Pending {
  readonly packages: readonly string[];
  readonly bump: 'major' | 'minor' | 'patch';
  readonly summary: string;
}

const BUMPS = ['major', 'minor', 'patch'] as const;

function parse(text: string): Pending | null {
  const match = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(text.replaceAll('\r\n', '\n'));
  if (match === null) return null;
  const entries = [
    ...(match[1] ?? '').matchAll(/^['"]?([^'":]+)['"]?\s*:\s*(major|minor|patch)\s*$/gm),
  ];
  if (entries.length === 0) return null;
  const bumps = entries.map((e) => e[2] as Pending['bump']);
  return {
    packages: entries.map((e) => e[1] ?? '').sort(),
    bump: BUMPS.find((b) => bumps.includes(b)) ?? 'patch',
    summary: (match[2] ?? '').trim(),
  };
}

async function pending(): Promise<Pending[]> {
  const dir = new URL('.changeset/', ROOT);
  const names = (await readdir(dir)).filter((n) => n.endsWith('.md') && n !== 'README.md').sort();
  const list = await Promise.all(
    names.map(async (n) => parse(await readFile(new URL(n, dir), 'utf8'))),
  );
  return list.filter((p): p is Pending => p !== null);
}

async function released(): Promise<string | null> {
  try {
    const text = await readFile(new URL('packages/pdfbastion/CHANGELOG.md', ROOT), 'utf8');
    // Changesets writes "# pdfbastion" first: the page has its own title.
    return text.replace(/^# .*\n+/, '').trim();
  } catch {
    return null;
  }
}

/** MDX reads `{`, `}` and `<` as code: changes are plain text. */
function escape(text: string): string {
  return text.replaceAll('{', '\\{').replaceAll('}', '\\}').replaceAll('<', '&lt;');
}

const changes = await pending();
const history = await released();
const parts = [
  '---',
  'title: Changelog',
  'description: What changed in each version of the packages.',
  '---',
  '',
  'Every package is released with the same version number.',
  '',
];
if (changes.length > 0) {
  parts.push('## Unreleased', '');
  for (const bump of BUMPS) {
    const group = changes.filter((c) => c.bump === bump);
    if (group.length === 0) continue;
    parts.push(`### ${bump[0]?.toUpperCase()}${bump.slice(1)} changes`, '');
    for (const change of group) {
      const [first = '', ...rest] = escape(change.summary).split('\n');
      parts.push(`- **${change.packages.join(', ')}**: ${first}`);
      for (const line of rest) parts.push(line.trim() === '' ? '' : `  ${line}`);
    }
    parts.push('');
  }
}
parts.push(
  history === null ? 'No version has been released yet: 0.1.0 will be the first.' : escape(history),
  '',
);
await writeFile(OUT, parts.join('\n'));
console.log(
  `Changelog: ${changes.length} pending changes${history === null ? '' : ', released versions'}`,
);
