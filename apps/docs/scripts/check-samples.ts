/**
 * Type-checks every code sample of the documentation (spec §13): extracts the `ts`, `tsx` and
 * `js` blocks of content/docs, writes each one as a module into .samples/, then compiles them
 * with TypeScript against the workspace packages. A block whose title names a file
 * (`title="info.cjs"`) keeps that extension. The generated API reference is skipped.
 */
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join, relative } from 'node:path';

const APP = new URL('..', import.meta.url).pathname;
const CONTENT = join(APP, 'content/docs');
const OUT = join(APP, '.samples');
const SKIP = new Set(['api', 'changelog.mdx']);
const LANGS = new Set(['ts', 'tsx', 'js']);

async function pages(dir: string): Promise<string[]> {
  const found: string[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (dirname(join(dir, entry.name)) === CONTENT && SKIP.has(entry.name)) continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) found.push(...(await pages(path)));
    else if (entry.name.endsWith('.mdx')) found.push(path);
  }
  return found;
}

/** Fenced blocks: language, meta line, code. */
function blocks(mdx: string): { lang: string; meta: string; code: string }[] {
  return [...mdx.matchAll(/^```(\w+)([^\n]*)\n([\s\S]*?)^```$/gm)].map((m) => ({
    lang: m[1] ?? '',
    meta: m[2] ?? '',
    code: m[3] ?? '',
  }));
}

await rm(OUT, { recursive: true, force: true });
await mkdir(OUT, { recursive: true });
let count = 0;
for (const page of (await pages(CONTENT)).sort()) {
  const name = relative(CONTENT, page)
    .replace(/\.mdx$/, '')
    .replaceAll('/', '_');
  for (const [index, block] of blocks(await readFile(page, 'utf8')).entries()) {
    if (!LANGS.has(block.lang)) continue;
    const title = /title="[^"]*\.(\w+)"/.exec(block.meta)?.[1];
    const extension = title ?? block.lang;
    // Every sample is a module of its own (top-level await, no clashing names).
    const isCommonJs = extension === 'cjs';
    const footer = isCommonJs || /^\s*(import|export)\s/m.test(block.code) ? '' : '\nexport {};\n';
    await writeFile(join(OUT, `${name}-${index + 1}.${extension}`), block.code + footer);
    count++;
  }
}

await writeFile(
  join(OUT, 'tsconfig.json'),
  `${JSON.stringify(
    {
      extends: '../../../tsconfig.base.json',
      compilerOptions: {
        lib: ['es2023', 'esnext.disposable', 'dom', 'dom.iterable'],
        types: ['node'],
        jsx: 'react-jsx',
        allowJs: true,
        checkJs: true,
        // Like Node.js: .ts files are ES modules (package.json below), .cjs files CommonJS.
        module: 'nodenext',
        moduleResolution: 'nodenext',
        isolatedDeclarations: false,
        declaration: false,
        noEmit: true,
      },
      include: ['./*'],
    },
    null,
    2,
  )}\n`,
);

await writeFile(join(OUT, 'package.json'), '{ "type": "module", "private": true }\n');

const tsc = join(
  dirname(createRequire(import.meta.url).resolve('typescript/package.json')),
  'bin/tsc',
);
try {
  execFileSync(process.execPath, [tsc, '-p', join(OUT, 'tsconfig.json')], { stdio: 'inherit' });
} catch {
  console.error(`\nA documentation sample does not compile (files in ${relative(APP, OUT)}/).`);
  process.exit(1);
}
console.log(`Samples: ${count} code blocks compile.`);
