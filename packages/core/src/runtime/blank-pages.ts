/** What the first phase of `removeBlankPages` found: both phases get the same arguments object. */
const found = new WeakMap<object, readonly number[]>();

/** @internal */
export function keepBlankPages(args: object, pages: readonly number[]): void {
  found.set(args, pages);
}

/** The blank pages (0-based) found for a step, once. @internal */
export function takeBlankPages(args: object): readonly number[] {
  const pages = found.get(args) ?? [];
  found.delete(args);
  return pages;
}
