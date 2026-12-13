/**
 * Reads the CHANGELOG.md files written by Changesets, one per package, and puts the same change
 * together when it is in several of them.
 */
export const BUMPS = ['major', 'minor', 'patch'] as const;

export type Bump = (typeof BUMPS)[number];

export interface Change {
  readonly packages: readonly string[];
  readonly bump: Bump;
  /** Markdown, without the commit. */
  readonly summary: string;
}

export interface Version {
  readonly version: string;
  readonly changes: readonly Change[];
}

function compareVersions(a: string, b: string): number {
  const [x, y] = [a, b].map((v) => v.split('.').map(Number));
  for (let i = 0; i < 3; i += 1) {
    const order = (y?.[i] ?? 0) - (x?.[i] ?? 0);
    if (order !== 0) return order;
  }
  return 0;
}

/**
 * The released versions, the latest first. Lists of updated dependencies are left out: a version
 * of a package without any other change says nothing.
 */
export function readChangelogs(files: readonly string[]): Version[] {
  const versions = new Map<string, Map<string, Change>>();
  for (const file of files) {
    const text = file.replaceAll('\r\n', '\n');
    const name = /^# (.+)$/m.exec(text)?.[1]?.trim() ?? '';
    for (const section of text.split(/^## /m).slice(1)) {
      const version = section.slice(0, section.indexOf('\n')).trim();
      const changes = versions.get(version) ?? new Map<string, Change>();
      versions.set(version, changes);
      for (const group of section.split(/^### /m).slice(1)) {
        const title = group.slice(0, group.indexOf('\n')).toLowerCase();
        const bump = BUMPS.find((b) => title.startsWith(b)) ?? 'patch';
        for (const item of group.split(/^- /m).slice(1)) {
          if (item.startsWith('Updated dependencies')) continue;
          const summary = item.replace(/^[0-9a-f]{7,40}: /, '').trim();
          const known = changes.get(summary);
          changes.set(summary, {
            packages: [...(known?.packages ?? []), name].sort(),
            bump: BUMPS.find((b) => b === bump || b === known?.bump) ?? bump,
            summary,
          });
        }
      }
    }
  }
  return [...versions]
    .map(([version, changes]) => ({ version, changes: [...changes.values()] }))
    .sort((a, b) => compareVersions(a.version, b.version));
}

/** MDX reads `{`, `}` and `<` as code: changes are plain text. Code spans stay as they are. */
function escape(text: string): string {
  return text.replace(/`[^`]*`|[{}<]/g, (match) => {
    if (match.startsWith('`')) return match;
    return match === '<' ? '&lt;' : `\\${match}`;
  });
}

/** Headings and lists for these changes, the most important first. */
export function changesToMdx(changes: readonly Change[]): string[] {
  const lines: string[] = [];
  for (const bump of BUMPS) {
    const group = changes.filter((change) => change.bump === bump);
    if (group.length === 0) continue;
    lines.push(`### ${bump[0]?.toUpperCase()}${bump.slice(1)} changes`, '');
    for (const { packages, summary } of group) {
      const [first = '', ...rest] = escape(summary).split('\n');
      lines.push(`- **${packages.join(', ')}**: ${first}`);
      // Lines of a released change are already indented, those of a pending one are not.
      for (const line of rest)
        lines.push(line.trim() === '' ? '' : `  ${line.replace(/^ {2}/, '')}`);
    }
    lines.push('');
  }
  return lines;
}
