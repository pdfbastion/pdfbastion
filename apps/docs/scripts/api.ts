/**
 * Generates the API reference (content/docs/api) from the packages' TSDoc: runs TypeDoc with the
 * Markdown plugin (typedoc.json), then turns its pages into Fumadocs pages: one per package, named
 * after it, with front matter and a sidebar. Run by `pnpm api` and before every build; the output
 * is not committed.
 */
import { execFileSync } from 'node:child_process';
import { readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const OUT = new URL('../content/docs/api/', import.meta.url).pathname;

/** TypeDoc module folder → package, in sidebar order. */
const PACKAGES = [
  { dir: 'core', name: '@pdfbastion/core', text: 'Pipeline, recipes, workers, documents, errors.' },
  { dir: 'forms', name: '@pdfbastion/forms', text: 'Fill and flatten forms, visual signatures.' },
  { dir: 'annotate', name: '@pdfbastion/annotate', text: 'Add, remove and flatten annotations.' },
  { dir: 'secure', name: '@pdfbastion/secure', text: 'Protect, unlock, redact, sanitize.' },
  { dir: 'optimize', name: '@pdfbastion/optimize', text: 'Compress.' },
  { dir: 'compare', name: '@pdfbastion/compare', text: 'Compare two PDFs.' },
  { dir: 'ocr', name: '@pdfbastion/ocr', text: 'Make scans searchable. Not in `pdfbastion`.' },
  { dir: 'heic', name: '@pdfbastion/heic', text: 'Read HEIC photos. Not in `pdfbastion`.' },
  { dir: 'tiff', name: '@pdfbastion/tiff', text: 'Read TIFF files. Not in `pdfbastion`.' },
  { dir: 'cli', name: '@pdfbastion/cli', text: 'The `pdfbastion` command, as a module.' },
] as const;

function frontmatter(title: string, description: string): string {
  return `---\ntitle: ${JSON.stringify(title)}\ndescription: ${JSON.stringify(description)}\n---\n\n`;
}

const typedoc = join(
  dirname(createRequire(import.meta.url).resolve('typedoc/package.json')),
  'bin/typedoc',
);
execFileSync(process.execPath, [typedoc], {
  stdio: 'inherit',
  cwd: new URL('..', import.meta.url).pathname,
});

for (const pkg of PACKAGES) {
  const from = join(OUT, pkg.dir, 'src.mdx');
  let page = await readFile(from, 'utf8');
  // TypeDoc's own title ("# core/src") becomes the front matter.
  page = page.replace(/^# .*\n+/, '');
  // Links between packages point at the renamed pages.
  page = page.replaceAll(/\.\.\/(\w+)\/src\.mdx/g, '$1.mdx');
  await writeFile(join(OUT, `${pkg.dir}.mdx`), frontmatter(pkg.name, pkg.text) + page);
  await rm(join(OUT, pkg.dir), { recursive: true });
}

await writeFile(
  join(OUT, 'index.mdx'),
  frontmatter('API reference', 'Every export of the packages, generated from their TSDoc.') +
    [
      'Generated from the source with TypeDoc. The `pdfbastion` package re-exports these, except',
      '`@pdfbastion/ocr`, `@pdfbastion/heic`, `@pdfbastion/tiff` and `@pdfbastion/cli`, and registers the plugins:',
      '`import { pdf } from "pdfbastion"` is all most projects need.',
      '',
      ...PACKAGES.map((p) => `- [${p.name}](./${p.dir}.mdx): ${p.text}`),
      '',
    ].join('\n'),
);
await writeFile(
  join(OUT, 'meta.json'),
  `${JSON.stringify({ title: 'API reference', pages: PACKAGES.map((p) => p.dir) }, null, 2)}\n`,
);

const files = await readdir(OUT);
console.log(`API reference: ${files.length} files in content/docs/api`);
// Nothing else is expected there.
for (const file of files) {
  if (
    file !== 'index.mdx' &&
    file !== 'meta.json' &&
    !PACKAGES.some((p) => file === `${p.dir}.mdx`)
  ) {
    throw new Error(`Unexpected file in the API reference: ${file}`);
  }
}
