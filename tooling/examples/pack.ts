/**
 * Packs every published package (`packages/*` without `"private": true`) into
 * `examples/.tarballs/<name>.tgz`, the exact files npm would receive. The examples install
 * these tarballs instead of a registry. Run after `pnpm build`.
 */
import { execFile } from 'node:child_process';
import { mkdir, readdir, readFile, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);

/** Repository root. */
export const ROOT: URL = new URL('../../', import.meta.url);
/** Where the tarballs go (git-ignored). */
export const TARBALLS: URL = new URL('examples/.tarballs/', ROOT);

interface Manifest {
  readonly name: string;
  readonly private?: boolean;
}

/** Packs the published packages and returns their names. */
export async function packAll(): Promise<string[]> {
  await rm(TARBALLS, { recursive: true, force: true });
  await mkdir(TARBALLS, { recursive: true });
  const packagesDir = new URL('packages/', ROOT);
  const names: string[] = [];
  for (const entry of await readdir(packagesDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const dir = new URL(`${entry.name}/`, packagesDir);
    const manifest = JSON.parse(await readFile(new URL('package.json', dir), 'utf8')) as Manifest;
    if (manifest.private === true) continue;
    await run('pnpm', ['pack', '--out', `${fileURLToPath(TARBALLS)}%s.tgz`], { cwd: dir });
    names.push(manifest.name);
  }
  return names.sort();
}

if (import.meta.main) {
  const names = await packAll();
  console.log(`Packed ${names.length} packages into examples/.tarballs/: ${names.join(', ')}`);
}
