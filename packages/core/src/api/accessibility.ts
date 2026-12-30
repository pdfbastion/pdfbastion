/**
 * `checkAccessibility()`: what it looks for, and what it gives.
 */
import type { PdfSource } from './inputs.ts';
import type { PageNumber } from './pages.ts';

/**
 * What `checkAccessibility()` looks for:
 *
 * - `title`: the document has a title.
 * - `language`: it says its language. `setMetadata({ language })` sets it.
 * - `tags`: it has tags, which say what is a title, a paragraph, a table.
 * - `image-alt`: each picture in the tags has a text that describes it.
 * - `heading-order`: titles start at level 1, and no level is skipped.
 * - `table-headers`: each table says which cells are headers.
 * - `field-name`: each form field that is seen has a description.
 * - `page-text`: no page is only a picture, such as a scan. `ocr()` adds the text.
 *
 * New rules may be added in minor versions.
 *
 * @public
 */
export type AccessibilityRule =
  | 'title'
  | 'language'
  | 'tags'
  | 'image-alt'
  | 'heading-order'
  | 'table-headers'
  | 'field-name'
  | 'page-text';

/** @public */
export interface AccessibilityIssue {
  readonly rule: AccessibilityRule;
  /** In English, for developers: translate by `rule`. */
  readonly message: string;
  /** Where it is, for an issue that has a place. */
  readonly page?: PageNumber;
  /** Name of the form field, for `field-name`. */
  readonly field?: string;
}

/** @public */
export interface AccessibilityReport {
  /**
   * What was found, the document first, then its pages. **An empty list does not mean that the
   * document is accessible**: a program cannot tell whether a text describes its picture well.
   */
  readonly issues: readonly AccessibilityIssue[];
  /**
   * The rules that could be checked. Without tags, those on pictures, titles and tables cannot, and
   * are not in the list.
   */
  readonly checked: readonly AccessibilityRule[];
}

/** @public */
export interface CheckAccessibilityOptions {
  readonly signal?: AbortSignal;
}

/** `checkAccessibility(source, options?)`. @public */
export type CheckAccessibilityFunction = (
  source: PdfSource,
  options?: CheckAccessibilityOptions,
) => Promise<AccessibilityReport>;
