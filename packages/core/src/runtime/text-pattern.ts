/**
 * How text is found, shared by search, redaction and personal-data detection. A string matches
 * case-insensitively, any run of white space matching any other; a pattern (a RegExp, or its JSON
 * form) as written; a detector by its own rules.
 */

/** A regular expression as recipes store it. @internal */
export interface JsonPattern {
  readonly source: string;
  readonly flags: string;
}

/** A piece of text found: where it starts and what it is. @internal */
export interface Span {
  readonly index: number;
  readonly text: string;
}

/** Finds pieces of text. @internal */
export interface TextMatcher {
  /** Non-empty, non-overlapping spans, in order. */
  find(text: string): Span[];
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

/**
 * Spans of a global regular expression. `accept` filters matches; `group` names a capture group
 * that is the span instead of the whole match (it must end the match).
 *
 * @internal
 */
export function regexMatcher(
  pattern: RegExp,
  options: { readonly accept?: (text: string) => boolean; readonly group?: string } = {},
): TextMatcher {
  return {
    find: (text) => {
      const spans: Span[] = [];
      for (const match of text.matchAll(pattern)) {
        const value = options.group ? match.groups?.[options.group] : match[0];
        if (!value) continue;
        if (options.accept && !options.accept(value)) continue;
        const index = options.group ? match.index + match[0].length - value.length : match.index;
        spans.push({ index, text: value });
      }
      return spans;
    },
  };
}

/** A matcher for a search query or a redaction text or pattern. @internal */
export function queryMatcher(query: string | RegExp | JsonPattern): TextMatcher {
  return regexMatcher(queryPattern(query));
}

/** Every span of every matcher, in order; a span inside a longer one is left out. @internal */
export function findAll(text: string, matchers: readonly TextMatcher[]): Span[] {
  const spans = matchers
    .flatMap((matcher) => matcher.find(text))
    .sort((a, b) => a.index - b.index || b.text.length - a.text.length);
  const kept: Span[] = [];
  let end = -1;
  for (const span of spans) {
    const spanEnd = span.index + span.text.length;
    if (spanEnd <= end) continue;
    kept.push(span);
    end = spanEnd;
  }
  return kept;
}

/** Removes every span the matchers find in `text`. @internal */
export function cutMatches(text: string, matchers: readonly TextMatcher[]): string {
  let out = '';
  let from = 0;
  for (const span of findAll(text, matchers)) {
    if (span.index < from) {
      from = Math.max(from, span.index + span.text.length);
      continue;
    }
    out += text.slice(from, span.index);
    from = span.index + span.text.length;
  }
  return out + text.slice(from);
}

/** Whether one of the matchers finds something in `text`. @internal */
export function hasMatch(text: string, matchers: readonly TextMatcher[]): boolean {
  return matchers.some((matcher) => matcher.find(text).length > 0);
}
