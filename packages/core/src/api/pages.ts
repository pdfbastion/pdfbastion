/**
 * Page selection.
 *
 * Pages are **1-based**. Negative numbers count from the end (`-1` is the last page). A page
 * number always refers to the document **as it is at that step** of the pipeline, after the
 * previous operations (e.g. after `removePages([1])`, the old page 2 is page 1).
 */

/** A 1-based page number, or a negative number counting from the end (`-1` = last). @public */
export type PageNumber = number;

/** An inclusive range of pages. `to` defaults to the last page. @public */
export interface PageRange {
  readonly from: PageNumber;
  readonly to?: PageNumber;
}

/**
 * Which pages an operation applies to.
 *
 * - `'all'`, `'odd'`, `'even'`, `'first'`, `'last'`
 * - an array of page numbers and ranges: `[1, { from: 4, to: 6 }, -1]`
 * - a range string, as typed in the CLI or the website: `'1-3, 5, 8-last'` (`last` and negative
 *   numbers allowed)
 *
 * @public
 */
export type PageSelection =
  'all' | 'odd' | 'even' | 'first' | 'last' | readonly (PageNumber | PageRange)[] | (string & {});
