/**
 * Word differences between two texts, and which pages of two documents go together.
 */

/** One edit: `count` items, taken from `a` and `b` in order. */
export interface Edit {
  readonly type: 'equal' | 'delete' | 'insert';
  readonly count: number;
}

/** Edits looked for before giving up on the shortest list: keeps time and memory bounded. */
const MAX_EDITS = 2000;

/**
 * The shortest list of edits turning `a` into `b` (Myers, "An O(ND) Difference Algorithm"). Past
 * `MAX_EDITS`, what lies between the common start and end is replaced whole: still right, only
 * less detailed.
 */
export function diff(a: readonly string[], b: readonly string[]): Edit[] {
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start += 1;
  let end = 0;
  while (
    end < a.length - start &&
    end < b.length - start &&
    a[a.length - 1 - end] === b[b.length - 1 - end]
  ) {
    end += 1;
  }
  const edits: Edit['type'][] = middle(
    a.slice(start, a.length - end),
    b.slice(start, b.length - end),
  );
  const out: { type: Edit['type']; count: number }[] = [];
  const add = (type: Edit['type'], count: number): void => {
    const last = out.at(-1);
    if (count === 0) return;
    if (last?.type === type) last.count += count;
    else out.push({ type, count });
  };
  add('equal', start);
  for (const type of edits) add(type, 1);
  add('equal', end);
  return out;
}

function middle(a: readonly string[], b: readonly string[]): Edit['type'][] {
  const n = a.length;
  const m = b.length;
  const max = Math.min(n + m, MAX_EDITS);
  // reached[k + offset]: how far into `a` the paths on diagonal k = x - y got.
  const offset = max + 1;
  const reached = new Int32Array(2 * offset + 1);
  /** `reached` before each round, its diagonals -d…d only. */
  const rounds: Int32Array[] = [];
  for (let d = 0; d <= max; d += 1) {
    rounds.push(reached.slice(offset - d, offset + d + 1));
    for (let k = -d; k <= d; k += 2) {
      let x = fromAbove(reached, offset, k, d)
        ? (reached[offset + k + 1] ?? 0)
        : (reached[offset + k - 1] ?? 0) + 1;
      while (x < n && x - k < m && a[x] === b[x - k]) x += 1;
      reached[offset + k] = x;
      if (x >= n && x - k >= m) return walkBack(rounds, n, m);
    }
  }
  return [
    ...Array.from<Edit['type']>({ length: n }).fill('delete'),
    ...Array.from<Edit['type']>({ length: m }).fill('insert'),
  ];
}

/** Whether the best path to diagonal `k` in round `d` comes by an insertion (from `k + 1`). */
function fromAbove(reached: Int32Array, center: number, k: number, d: number): boolean {
  return k === -d || (k !== d && (reached[center + k - 1] ?? 0) < (reached[center + k + 1] ?? 0));
}

function walkBack(rounds: readonly Int32Array[], n: number, m: number): Edit['type'][] {
  const out: Edit['type'][] = [];
  let x = n;
  let y = m;
  for (let d = rounds.length - 1; d > 0; d -= 1) {
    const before = rounds[d] ?? new Int32Array(0);
    const k = x - y;
    const insert = fromAbove(before, d, k, d);
    const previousK = insert ? k + 1 : k - 1;
    const previousX = before[d + previousK] ?? 0;
    const previousY = previousX - previousK;
    while (x > previousX && y > previousY) {
      out.push('equal');
      x -= 1;
      y -= 1;
    }
    out.push(insert ? 'insert' : 'delete');
    x = previousX;
    y = previousY;
  }
  for (; x > 0; x -= 1) out.push('equal');
  return out.reverse();
}

// ─── words ─────────────────────────────────────────────────────────────────────────────────

interface Word {
  readonly text: string;
  readonly start: number;
  readonly end: number;
}

/** Words by white space; Chinese and Japanese, written without spaces, by character. */
const WORD =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]|[^\s\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]+/gu;

/** The words of a page, the same however its lines break. */
function words(text: string): Word[] {
  return Array.from(text.matchAll(WORD), (match) => ({
    text: match[0].normalize('NFC'),
    start: match.index,
    end: match.index + match[0].length,
  }));
}

/** Words removed from `a` and added in `b`, in reading order. */
export function textChanges(
  a: string,
  b: string,
): { readonly type: 'insert' | 'delete'; readonly text: string }[] {
  const [from, to] = [words(a), words(b)];
  const out: { type: 'insert' | 'delete'; text: string }[] = [];
  let [x, y] = [0, 0];
  for (const { type, count } of diff(
    from.map(({ text }) => text),
    to.map(({ text }) => text),
  )) {
    if (type !== 'equal') {
      const [source, list, at] = type === 'delete' ? [a, from, x] : [b, to, y];
      const text = source.slice(list[at]?.start, list[at + count - 1]?.end).replace(/\s+/g, ' ');
      out.push({ type, text });
    }
    if (type !== 'insert') x += count;
    if (type !== 'delete') y += count;
  }
  return out;
}

// ─── pages ─────────────────────────────────────────────────────────────────────────────────

/** Indexes of two pages that go together; one is missing for an added or removed page. */
export interface PagePair {
  readonly a?: number;
  readonly b?: number;
}

/** Share of common words under which two pages are not versions of one page. */
const SAME_PAGE = 0.3;
/** Above this many combinations, pages between two identical ones are paired in order. */
const MAX_COMBINATIONS = 40_000;

function wordCounts(text: string): Map<string, number> {
  const out = new Map<string, number>();
  for (const word of words(text)) out.set(word.text, (out.get(word.text) ?? 0) + 1);
  return out;
}

/** Common words of two pages, 0–1. */
function similarity(a: ReadonlyMap<string, number>, b: ReadonlyMap<string, number>): number {
  let common = 0;
  let total = 0;
  for (const [word, count] of a) {
    common += Math.min(count, b.get(word) ?? 0);
    total += count;
  }
  for (const count of b.values()) total += count;
  return total === 0 ? 1 : (2 * common) / total;
}

/** Pair `countA` pages with `countB`, in order, the extra ones alone at the end. */
export function pairInOrder(countA: number, countB: number): PagePair[] {
  return Array.from({ length: Math.max(countA, countB) }, (_, i) => ({
    ...(i < countA ? { a: i } : {}),
    ...(i < countB ? { b: i } : {}),
  }));
}

/** Pair the pages of two documents of different lengths from their texts, keeping the order. */
export function pairPages(a: readonly string[], b: readonly string[]): PagePair[] {
  const normal = (text: string): string => text.replace(/\s+/g, ' ').trim();
  const out: PagePair[] = [];
  let [x, y] = [0, 0];
  let [deleted, inserted] = [0, 0];
  const closeGap = (): void => {
    const gap = pairGap(a.slice(x, x + deleted), b.slice(y, y + inserted));
    for (const pair of gap) {
      out.push({
        ...(pair.a === undefined ? {} : { a: x + pair.a }),
        ...(pair.b === undefined ? {} : { b: y + pair.b }),
      });
    }
    x += deleted;
    y += inserted;
    [deleted, inserted] = [0, 0];
  };
  for (const { type, count } of diff(a.map(normal), b.map(normal))) {
    if (type === 'delete') deleted += count;
    else if (type === 'insert') inserted += count;
    else {
      closeGap();
      for (let i = 0; i < count; i += 1) out.push({ a: x++, b: y++ });
    }
  }
  closeGap();
  return out;
}

/** Pair pages that all changed: the pairing with the most words in common. */
function pairGap(a: readonly string[], b: readonly string[]): PagePair[] {
  const [n, m] = [a.length, b.length];
  if (n === m || n === 0 || m === 0 || n * m > MAX_COMBINATIONS) return pairInOrder(n, m);
  const [countsA, countsB] = [a.map(wordCounts), b.map(wordCounts)];
  const width = m + 1;
  // best[i * width + j]: the best total for the pages from i in `a` and from j in `b`.
  const best = new Float64Array((n + 1) * width);
  const scores = new Float64Array((n + 1) * width);
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      const at = i * width + j;
      const score = similarity(countsA[i] ?? new Map(), countsB[j] ?? new Map());
      scores[at] = score;
      best[at] = Math.max(
        best[at + width] ?? 0,
        best[at + 1] ?? 0,
        score >= SAME_PAGE ? score + (best[at + width + 1] ?? 0) : 0,
      );
    }
  }
  const out: PagePair[] = [];
  let [i, j] = [0, 0];
  while (i < n || j < m) {
    const at = i * width + j;
    const score = scores[at] ?? 0;
    if (i < n && j < m && score >= SAME_PAGE && best[at] === score + (best[at + width + 1] ?? 0)) {
      out.push({ a: i++, b: j++ });
    } else if (j >= m || (i < n && best[at] === best[at + width])) {
      out.push({ a: i++ });
    } else {
      out.push({ b: j++ });
    }
  }
  return out;
}
