/**
 * Says what is wrong with a value refused by a schema: which option, and what it must be.
 *
 * `zod/mini` answers "Invalid input" to everything; its full messages are a large file, and turning
 * them on would change the messages of an application that uses the same copy of zod. Received
 * values are never shown: they may be passwords or text from a document.
 */
import type * as z from 'zod/mini';

import { PdfBastionError } from '../errors.ts';

/** @internal */
export interface Problem {
  /** `areas[0].page`; empty for the options as a whole. */
  readonly path: string;
  readonly message: string;
}

type Issue = z.core.$ZodIssue;
type Path = readonly PropertyKey[];

const MAX_SHOWN = 5;

const TYPES: Readonly<Record<string, string>> = {
  string: 'a string',
  number: 'a number',
  int: 'a whole number',
  boolean: 'a boolean',
  array: 'an array',
  object: 'an object',
  record: 'an object',
};

const quote = (text: unknown): string => JSON.stringify(text);
const plural = (count: number | bigint, noun: string): string =>
  `${count} ${noun}${Number(count) === 1 ? '' : 's'}`;

/** `a, b or c`. */
function list(items: readonly string[], word: 'and' | 'or'): string {
  const last = items.at(-1) ?? '';
  return items.length < 2 ? last : `${items.slice(0, -1).join(', ')} ${word} ${last}`;
}

function pathText(path: Path): string {
  return path.reduce<string>(
    (text, key) =>
      typeof key === 'number'
        ? `${text}[${key}]`
        : `${text}${text === '' ? '' : '.'}${String(key)}`,
    '',
  );
}

function valueAt(value: unknown, path: Path): unknown {
  return path.reduce<unknown>(
    (current, key) =>
      typeof current === 'object' && current !== null && Object.hasOwn(current, key)
        ? (current as Record<PropertyKey, unknown>)[key]
        : undefined,
    value,
  );
}

/** What a value must be, for an issue about the value itself; `undefined` for other issues. */
function expectation(issue: Issue): string | undefined {
  switch (issue.code) {
    case 'invalid_type':
      return TYPES[issue.expected] ?? `a ${issue.expected}`;
    case 'invalid_value':
      return list(issue.values.map(quote), 'or');
    case 'invalid_union': {
      const { options } = issue as { options?: readonly unknown[] };
      if (options) return list(options.map(quote), 'or');
      const each = issue.errors.map((branch) => branch.find((i) => i.path.length === 0));
      const parts = each.map((i) => i && expectation(i));
      return parts.every((part) => part !== undefined)
        ? list([...new Set(parts)], 'or')
        : undefined;
    }
    default:
      return undefined;
  }
}

function size(issue: Issue): string | undefined {
  if (issue.code !== 'too_small' && issue.code !== 'too_big') return undefined;
  const least = issue.code === 'too_small';
  const limit = least ? issue.minimum : issue.maximum;
  const bound = least ? 'at least' : 'at most';
  if (issue.origin === 'string') {
    return least && limit === 1
      ? 'must not be empty'
      : `must have ${bound} ${plural(limit, 'character')}`;
  }
  if (issue.origin === 'array') {
    return least && limit === 1
      ? 'must not be empty'
      : `must have ${bound} ${plural(limit, 'item')}`;
  }
  if (issue.inclusive === false) return `must be ${least ? 'more' : 'less'} than ${limit}`;
  return `must be ${bound} ${limit}`;
}

function unknownOptions(keys: readonly string[], path: string): Problem {
  const where = path === '' ? '' : ` in ${quote(path)}`;
  return {
    path,
    message: `unknown option${keys.length === 1 ? '' : 's'} ${list(keys.map(quote), 'and')}${where}`,
  };
}

/** Keys refused at the root of a branch of a union. */
const refusedKeys = (branch: readonly Issue[]): string[] =>
  branch.flatMap((i) => (i.code === 'unrecognized_keys' && i.path.length === 0 ? i.keys : []));

function explainUnion(
  branches: readonly (readonly Issue[])[],
  path: Path,
  root: unknown,
): Problem[] | undefined {
  const value = valueAt(root, path);
  // Branches for this kind of value: a string is not compared with what an object must contain.
  const viable = branches.filter(
    (branch) => !branch.some((i) => i.path.length === 0 && expectation(i) !== undefined),
  );
  const [first] = viable;
  if (!first) return undefined;
  const at = pathText(path);
  const explained = (branch: readonly Issue[]): Problem[] =>
    branch.flatMap((i) => explainIssue({ ...i, path: [...path, ...i.path] }, root));
  if (viable.length === 1) return explained(first);

  const refused = viable.map(refusedKeys);
  const unknown = (refused[0] ?? []).filter((key) => refused.every((keys) => keys.includes(key)));
  if (unknown.length > 0) return [unknownOptions(unknown, at)];
  // A branch that only refuses some options: they belong to another branch.
  const left = refused.find((keys, i) => keys.length > 0 && viable[i]?.length === 1);
  if (left) {
    const right = [...new Set(refused.flat())].filter((key) => !left.includes(key));
    const names = (keys: readonly string[]): string => list(keys.map(quote), 'and');
    const where = at === '' ? '' : ` in ${quote(at)}`;
    if (right.length === 0) return [unknownOptions(left, at)];
    return [{ path: at, message: `${names(left)} cannot be used with ${names(right)}${where}` }];
  }

  // `{ type: 'circle' }` when each branch has its own `type`.
  const kinds = viable.map((branch) =>
    branch.find((i) => i.code === 'invalid_value' && i.path.length === 1),
  );
  const key = kinds[0]?.path[0];
  if (key !== undefined && kinds.every((issue) => issue?.path[0] === key)) {
    const values = kinds.flatMap((i) => (i?.code === 'invalid_value' ? i.values : []));
    return explainIssue({ code: 'invalid_value', values, path: [...path, key], message: '' }, root);
  }

  const fewest = Math.min(...viable.map((branch) => branch.length));
  const closest = viable.filter((branch) => branch.length === fewest);
  const missing = closest.map((branch) =>
    branch.find((i) => i.path.length === 1 && valueAt(value, i.path) === undefined),
  );
  if (closest.length > 1 && missing.every((issue) => issue !== undefined)) {
    const names = [...new Set(missing.map((issue) => quote(pathText([...path, ...issue.path]))))];
    if (names.length > 1) return [{ path: at, message: `${list(names, 'or')} is missing` }];
  }
  return explained(closest[0] ?? first);
}

function explainIssue(issue: Issue, root: unknown): Problem[] {
  const path = pathText(issue.path);
  const name = path === '' ? 'the value' : quote(path);
  if (issue.code === 'unrecognized_keys') return [unknownOptions(issue.keys, path)];
  if (issue.path.length > 0 && valueAt(root, issue.path) === undefined) {
    const allowed =
      issue.code === 'invalid_value' || (issue.code === 'invalid_union' && 'options' in issue)
        ? `: it must be ${expectation(issue) ?? ''}`
        : '';
    return [{ path, message: `${name} is missing${allowed}` }];
  }
  if (issue.code === 'invalid_union') {
    const inside = explainUnion(issue.errors, issue.path, root);
    if (inside) return inside;
  }
  const expected = expectation(issue);
  if (expected !== undefined) return [{ path, message: `${name} must be ${expected}` }];
  const limits = size(issue);
  if (limits !== undefined) return [{ path, message: `${name} ${limits}` }];
  // Our own checks come with their message.
  const message = issue.message.replace(/\.$/, '');
  return [{ path, message: path === '' ? message : `${name}: ${message}` }];
}

/** @internal */
export function explain(error: z.core.$ZodError, value: unknown): Problem[] {
  return error.issues.flatMap((issue) => explainIssue(issue, value));
}

/** The problems as one sentence. @internal */
export function problemText(problems: readonly Problem[]): string {
  const shown = problems.slice(0, MAX_SHOWN).map(({ message }) => message);
  if (problems.length > MAX_SHOWN) shown.push(`and ${problems.length - MAX_SHOWN} more`);
  return `${shown.join('; ')}.`;
}

/**
 * Refuse options that a method does not know, so that a typing mistake is never ignored.
 * Options that are `undefined` count as not given.
 *
 * @param method As the caller writes it: `save()`.
 * @internal
 */
export function checkOptions(method: string, options: unknown, known: readonly string[]): void {
  if (options === undefined) return;
  if (typeof options !== 'object' || options === null || Array.isArray(options)) {
    throw new PdfBastionError('INVALID_ARGUMENT', `The options of ${method} must be an object.`);
  }
  const unknown = Object.entries(options)
    .filter(([key, value]) => value !== undefined && !known.includes(key))
    .map(([key]) => key);
  if (unknown.length === 0) return;
  const problem = unknownOptions(unknown, '');
  throw new PdfBastionError(
    'INVALID_ARGUMENT',
    `Invalid options for ${method}: ${problemText([problem])}`,
    { details: { issues: [problem] } },
  );
}

/** The options every run takes. @internal */
export const RUN_OPTIONS = ['signal', 'onProgress', 'onWarning'] as const;
