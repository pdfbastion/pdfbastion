import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

type Manifest = {
  name: string;
  version: string;
  private?: boolean;
  license?: string;
  type?: string;
  sideEffects?: unknown;
  files?: string[];
  engines?: { node?: string };
  publishConfig?: { access?: string; provenance?: boolean };
  repository?: { directory?: string };
  exports?: Record<string, unknown>;
  dependencies?: Record<string, string>;
};

const root = new URL('../..', import.meta.url).pathname;
const dirs = readdirSync(join(root, 'packages'));
const read = <T>(path: string): T => JSON.parse(readFileSync(join(root, path), 'utf8')) as T;
const packages = dirs.map((dir) => ({
  dir,
  pkg: read<Manifest>(`packages/${dir}/package.json`),
}));
const published = packages.filter(({ pkg }) => !pkg.private);
const changesets = read<{ fixed: string[][] }>('.changeset/config.json');

describe('published packages', () => {
  it('exist', () => {
    expect(published.map(({ pkg }) => pkg.name).sort()).toEqual([
      '@pdfbastion/annotate',
      '@pdfbastion/cli',
      '@pdfbastion/compare',
      '@pdfbastion/core',
      '@pdfbastion/forms',
      '@pdfbastion/heic',
      '@pdfbastion/ocr',
      '@pdfbastion/optimize',
      '@pdfbastion/secure',
      '@pdfbastion/tiff',
      'pdfbastion',
    ]);
  });

  it.each(published)('$pkg.name follows the package conventions', ({ dir, pkg }) => {
    expect(pkg.license).toBe('MIT');
    expect(existsSync(join(root, 'packages', dir, 'LICENSE'))).toBe(true);
    expect(existsSync(join(root, 'packages', dir, 'README.md'))).toBe(true);
    expect(pkg.type).toBe('module');
    expect(pkg.sideEffects).toBeDefined();
    expect(pkg.files).toEqual(['dist']);
    expect(pkg.engines?.node).toBe('>=22');
    expect(pkg.publishConfig).toEqual({ access: 'public', provenance: true });
    expect(pkg.repository?.directory).toBe(`packages/${dir}`);
    expect(pkg.exports?.['.']).toEqual({
      import: { types: './dist/index.d.ts', default: './dist/index.js' },
      require: { types: './dist/index.d.cts', default: './dist/index.cjs' },
    });
  });

  it('all share one fixed Changesets group', () => {
    expect(changesets.fixed).toHaveLength(1);
    expect([...(changesets.fixed[0] ?? [])].sort()).toEqual(
      published.map(({ pkg }) => pkg.name).sort(),
    );
  });

  it('only depend on each other through workspace ranges', () => {
    for (const { pkg } of published) {
      for (const [name, range] of Object.entries(pkg.dependencies ?? {})) {
        if (name === 'pdfbastion' || name.startsWith('@pdfbastion/')) {
          expect(range, `${pkg.name} → ${name}`).toBe('workspace:*');
        }
      }
    }
  });
});

describe('private packages', () => {
  it('are never part of the release group', () => {
    const privateNames = packages.filter(({ pkg }) => pkg.private).map(({ pkg }) => pkg.name);
    expect(privateNames).toContain('@pdfbastion/test-utils');
    for (const name of privateNames) {
      expect(changesets.fixed.flat()).not.toContain(name);
    }
  });
});
