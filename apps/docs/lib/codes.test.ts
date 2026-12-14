/** The page "Errors and warnings" has every code of the library, and no other. */
import { readFile } from 'node:fs/promises';

import { ERROR_CODES, WARNING_CODES } from 'pdfbastion';
import { describe, expect, it } from 'vitest';

const page = await readFile(
  new URL('../content/docs/concepts/errors.mdx', import.meta.url),
  'utf8',
);
const [errors = '', warnings = ''] = page.split('\n## ').slice(1);
const codes = (section: string): string[] =>
  [...section.matchAll(/^\| `([A-Z_]+)`/gm)].map((match) => match[1] ?? '');

describe('errors.mdx', () => {
  it('lists every error', () => {
    expect(codes(errors).sort()).toEqual([...ERROR_CODES].sort());
  });

  it('lists every warning', () => {
    expect(codes(warnings).sort()).toEqual([...WARNING_CODES].sort());
  });
});
