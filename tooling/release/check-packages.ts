/**
 * Checks the published packages the way npm will receive them: packs them (`pnpm pack`, like
 * `changeset publish`), then runs on each tarball:
 *
 * - publint (strict): `exports`, `main`, `types` and `files` point to files that exist and match
 *   their format.
 * - Are the Types Wrong? (profile `node16`): the types resolve for CommonJS and ES module imports
 *   in Node and in bundlers. The `node10` resolution of TypeScript predates `exports` and cannot
 *   see subpath entries such as `@pdfbastion/core/internal`: it is left out.
 *
 * Usage: `pnpm packages:check`, after `pnpm build`.
 */
import { execFile } from 'node:child_process';
import { readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { packAll, TARBALLS } from '../examples/pack.ts';

const run = promisify(execFile);

/** Runs a command; returns its output and whether it succeeded. */
async function check(command: string, args: string[]): Promise<{ ok: boolean; output: string }> {
  try {
    const { stdout, stderr } = await run(command, args, { maxBuffer: 16 * 1024 * 1024 });
    return { ok: true, output: stdout + stderr };
  } catch (error) {
    const { stdout = '', stderr = '' } = error as { stdout?: string; stderr?: string };
    return { ok: false, output: stdout + stderr };
  }
}

await packAll();
const tarballs = (await readdir(TARBALLS)).filter((name) => name.endsWith('.tgz')).sort();
const failures: string[] = [];

for (const name of tarballs) {
  const tarball = fileURLToPath(new URL(name, TARBALLS));
  const results = [
    { tool: 'publint', ...(await check('pnpm', ['exec', 'publint', 'run', tarball, '--strict'])) },
    {
      tool: 'attw',
      ...(await check('pnpm', [
        'exec',
        'attw',
        tarball,
        '--profile',
        'node16',
        '--format',
        'table-flipped',
        '--no-emoji',
      ])),
    },
  ];
  for (const { tool, ok, output } of results) {
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${tool} ${name}`);
    if (!ok) {
      console.log(output);
      failures.push(`${tool} ${name}`);
    }
  }
}

if (failures.length > 0) {
  console.error(`\npackages:check: ${failures.length} failure(s): ${failures.join(', ')}`);
  process.exit(1);
}
console.log(`\npackages:check: ${tarballs.length} packages pass publint and attw.`);
