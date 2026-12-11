import { describe, expect, it } from 'vitest';

import { changelogSection, parseTag } from '../release/github-releases.ts';

const CHANGELOG = `# @pdfbastion/core

## 0.2.0

### Minor Changes

- abc1234: Add crop.

## 0.1.0

### Minor Changes

- def5678: First release.
`;

describe('parseTag', () => {
  it('splits scoped and unscoped tags', () => {
    expect(parseTag('@pdfbastion/core@0.1.0')).toEqual({
      name: '@pdfbastion/core',
      version: '0.1.0',
    });
    expect(parseTag('pdfbastion@0.1.0')).toEqual({ name: 'pdfbastion', version: '0.1.0' });
  });

  it('rejects tags without a version', () => {
    expect(parseTag('v1')).toBeUndefined();
    expect(parseTag('@pdfbastion/core')).toBeUndefined();
  });
});

describe('changelogSection', () => {
  it('returns the notes of one version, up to the next heading', () => {
    expect(changelogSection(CHANGELOG, '0.2.0')).toBe('### Minor Changes\n\n- abc1234: Add crop.');
  });

  it('returns the last version up to the end', () => {
    expect(changelogSection(CHANGELOG, '0.1.0')).toBe(
      '### Minor Changes\n\n- def5678: First release.',
    );
  });

  it('returns undefined for a version that is not there', () => {
    expect(changelogSection(CHANGELOG, '1.0.0')).toBeUndefined();
  });
});
