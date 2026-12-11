/**
 * After `changeset publish`: pushes the tags it created on the release commit
 * (`pdfbastion@0.1.0`, `@pdfbastion/core@0.1.0`…) and opens one GitHub Release per tag, with the
 * notes of that version from the package's CHANGELOG.md. A release that already exists is left
 * as it is, so the workflow can run again safely.
 *
 * Usage (CI, release workflow): `node tooling/release/github-releases.ts`, with `GH_TOKEN` set.
 */
import { execFile } from 'node:child_process';
import { mkdtemp, readdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);

const ROOT = new URL('../../', import.meta.url);

interface Manifest {
  readonly name: string;
  readonly version: string;
  readonly private?: boolean;
}

/** Published packages by name, with their folder. */
async function publishedPackages(): Promise<Map<string, { dir: URL; version: string }>> {
  const packages = new Map<string, { dir: URL; version: string }>();
  const packagesDir = new URL('packages/', ROOT);
  for (const entry of await readdir(packagesDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const dir = new URL(`${entry.name}/`, packagesDir);
    const manifest = JSON.parse(await readFile(new URL('package.json', dir), 'utf8')) as Manifest;
    if (manifest.private !== true) packages.set(manifest.name, { dir, version: manifest.version });
  }
  return packages;
}

/** The `## <version>` section of a changelog, without its heading. */
export function changelogSection(changelog: string, version: string): string | undefined {
  const lines = changelog.split('\n');
  const start = lines.findIndex((line) => line.trim() === `## ${version}`);
  if (start === -1) return undefined;
  const end = lines.findIndex((line, i) => i > start && line.startsWith('## '));
  return lines
    .slice(start + 1, end === -1 ? undefined : end)
    .join('\n')
    .trim();
}

/** Splits `@scope/name@1.2.3` or `name@1.2.3` into its package name and version. */
export function parseTag(tag: string): { name: string; version: string } | undefined {
  const at = tag.lastIndexOf('@');
  if (at <= 0) return undefined;
  return { name: tag.slice(0, at), version: tag.slice(at + 1) };
}

async function releaseExists(tag: string): Promise<boolean> {
  try {
    await run('gh', ['release', 'view', tag, '--json', 'tagName']);
    return true;
  } catch {
    return false;
  }
}

if (import.meta.main) {
  const packages = await publishedPackages();
  const { stdout } = await run('git', ['tag', '--points-at', 'HEAD']);
  const tags = stdout
    .split('\n')
    .map((tag) => tag.trim())
    .filter((tag) => {
      const parsed = parseTag(tag);
      return parsed !== undefined && packages.get(parsed.name)?.version === parsed.version;
    })
    .sort();

  if (tags.length === 0) {
    console.log('github-releases: no new package tag on this commit, nothing to release.');
    process.exit(0);
  }

  await run('git', ['push', 'origin', ...tags.map((tag) => `refs/tags/${tag}`)]);
  console.log(`github-releases: pushed ${tags.join(', ')}`);

  const notesDir = await mkdtemp(join(tmpdir(), 'release-notes-'));
  for (const tag of tags) {
    if (await releaseExists(tag)) {
      console.log(`github-releases: ${tag} already has a release`);
      continue;
    }
    const { name, version } = parseTag(tag)!;
    const { dir } = packages.get(name)!;
    const changelog = await readFile(new URL('CHANGELOG.md', dir), 'utf8');
    const section = changelogSection(changelog, version);
    if (section === undefined) throw new Error(`No "## ${version}" section in ${name}'s CHANGELOG`);
    const notes = join(notesDir, `${tag.replaceAll('/', '_')}.md`);
    await writeFile(
      notes,
      `${section}\n\nnpm: https://www.npmjs.com/package/${name}/v/${version}\n`,
    );
    await run('gh', [
      'release',
      'create',
      tag,
      '--title',
      tag,
      '--notes-file',
      notes,
      '--verify-tag',
    ]);
    console.log(`github-releases: released ${tag}`);
  }
  console.log('github-releases: done.');
}
