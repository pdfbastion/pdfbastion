/**
 * How a text query matches, shared by search and redaction: a string matches case-insensitively,
 * any run of white space matching any other; a pattern (a RegExp, or its JSON form) as written.
 */

/** A regular expression as recipes store it. @internal */
export interface JsonPattern {
  readonly source: string;
  readonly flags: string;
}

/** A global regular expression for a query. @internal */
export function queryPattern(query: string | RegExp | JsonPattern): RegExp {
  if (typeof query === 'string') {
    return new RegExp(
      query
        .trim()
        .split(/\s+/)
        .map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
        .join('\\s+'),
      'giu',
    );
  }
  const flags = query.flags.includes('g') ? query.flags : `${query.flags}g`;
  return new RegExp(query.source, flags);
}

/** Removes every match of `patterns` from `text`. @internal */
export function cutMatches(text: string, patterns: readonly RegExp[]): string {
  return patterns.reduce((value, pattern) => value.replace(pattern, ''), text);
}

/** Whether `text` holds a non-empty match of one of `patterns`. @internal */
export function hasMatch(text: string, patterns: readonly RegExp[]): boolean {
  return patterns.some((pattern) => [...text.matchAll(pattern)].some((match) => match[0] !== ''));
}
