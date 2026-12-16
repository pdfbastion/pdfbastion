/**
 * Argument parsing on top of Node's `util.parseArgs`.
 */
import type { Rect } from '@pdfbastion/core';

import { UsageError } from './io.ts';

/** Options every command accepts. @internal */
export const COMMON_OPTIONS: {
  readonly output: { readonly type: 'string'; readonly short: 'o' };
  readonly force: { readonly type: 'boolean'; readonly short: 'f' };
  readonly quiet: { readonly type: 'boolean'; readonly short: 'q' };
  readonly help: { readonly type: 'boolean'; readonly short: 'h' };
} = {
  output: { type: 'string', short: 'o' },
  force: { type: 'boolean', short: 'f' },
  quiet: { type: 'boolean', short: 'q' },
  help: { type: 'boolean', short: 'h' },
};

/**
 * Run `util.parseArgs` (strict, positionals allowed); its errors become usage errors.
 *
 * @internal
 */
export function usage<T>(parse: () => T): T {
  try {
    return parse();
  } catch (cause) {
    throw new UsageError(cause instanceof Error ? cause.message : String(cause));
  }
}

/**
 * Join `--name -90` into `--name=-90` for options taking a negative number, which `parseArgs`
 * would read as an option.
 *
 * @internal
 */
export function negativeValues(args: readonly string[], names: readonly string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i] ?? '';
    const next = args[i + 1];
    if (
      names.includes(arg.replace(/^--/, '')) &&
      arg.startsWith('--') &&
      next !== undefined &&
      /^-\d/.test(next)
    ) {
      out.push(`${arg}=${next}`);
      i += 1;
    } else {
      out.push(arg);
    }
  }
  return out;
}

/** A positive integer option. @internal */
export function integer(name: string, value: string, min = 1): number {
  if (!/^\d+$/.test(value) || Number(value) < min) {
    throw new UsageError(`--${name} must be an integer of at least ${min} (got "${value}").`);
  }
  return Number(value);
}

/** A quality, 1 to 100. @internal */
export function percent(name: string, value: string): number {
  const number = integer(name, value);
  if (number > 100) throw new UsageError(`--${name} must be at most 100 (got "${value}").`);
  return number;
}

/** A size with an optional unit: `500000`, `500k`, `2M`. @internal */
export function byteSize(name: string, value: string): number {
  const match = /^(\d+(?:\.\d+)?)\s*([kmg]?)b?$/i.exec(value.trim());
  if (!match) throw new UsageError(`--${name} must be a size like 500k or 2M (got "${value}").`);
  const unit = { '': 1, k: 1024, m: 1024 ** 2, g: 1024 ** 3 }[(match[2] ?? '').toLowerCase()] ?? 1;
  return Math.round(Number(match[1]) * unit);
}

/** `key=value` pairs of a repeated option. @internal */
export function pairs(name: string, values: readonly string[] | undefined): Map<string, string> {
  const out = new Map<string, string>();
  for (const value of values ?? []) {
    const at = value.indexOf('=');
    if (at <= 0) throw new UsageError(`--${name} expects name=value (got "${value}").`);
    const key = value.slice(0, at);
    if (out.has(key)) throw new UsageError(`--${name} ${key} is given twice.`);
    out.set(key, value.slice(at + 1));
  }
  return out;
}

/** The output path, required. @internal */
export function requireOutput(output: string | undefined, what = 'the output file'): string {
  if (output === undefined || output === '') {
    throw new UsageError(`Missing -o/--output: ${what}.`);
  }
  return output;
}

/** `page:x,y,width,height`, in points from the top-left of the displayed page. @internal */
export function area(value: string): { readonly page: number; readonly area: Rect } {
  const match = /^(-?\d+):([^,]+),([^,]+),([^,]+),([^,]+)$/.exec(value.replace(/\s+/g, ''));
  const numbers = match?.slice(2).map(Number) ?? [];
  if (!match || numbers.some((n) => !Number.isFinite(n))) {
    throw new UsageError(`--area ${value} must look like 1:72,100,200,40 (page:x,y,width,height).`);
  }
  const [x = 0, y = 0, width = 0, height = 0] = numbers;
  return { page: Number(match[1]), area: { x, y, width, height } };
}
