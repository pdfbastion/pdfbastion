import { describe, expect, it } from 'vitest';

import { changesToMdx, readChangelogs } from './changelog';

const CORE = `# @pdfbastion/core

## 0.10.0

### Minor Changes

- 04b2f8c: Add \`ocr({ language })\`, for {scans} < 600 dpi.
  It is new.

## 0.9.0

### Patch Changes

- 0ad0feb: Security: cover the words.
`;

const CLI = `# @pdfbastion/cli

## 0.10.0

### Patch Changes

- 04b2f8c: Add \`ocr({ language })\`, for {scans} < 600 dpi.
  It is new.
- Updated dependencies [04b2f8c]
  - @pdfbastion/core@0.10.0
`;

describe('changelog page', () => {
  const versions = readChangelogs([CORE, CLI]);

  it('puts a change of several packages together, the latest version first', () => {
    expect(versions.map(({ version }) => version)).toEqual(['0.10.0', '0.9.0']);
    expect(versions[0]?.changes).toEqual([
      {
        packages: ['@pdfbastion/cli', '@pdfbastion/core'],
        bump: 'minor',
        summary: 'Add `ocr({ language })`, for {scans} < 600 dpi.\n  It is new.',
      },
    ]);
  });

  it('escapes what MDX reads as code, except in code spans', () => {
    expect(changesToMdx(versions[0]?.changes ?? [])).toEqual([
      '### Minor changes',
      '',
      '- **@pdfbastion/cli, @pdfbastion/core**: Add `ocr({ language })`, for \\{scans\\} &lt; 600 dpi.',
      '  It is new.',
      '',
    ]);
  });
});
