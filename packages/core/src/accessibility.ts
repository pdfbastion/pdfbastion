/** `checkAccessibility()`: opens the document in its own worker, and reports. */
import type { AccessibilityReport, CheckAccessibilityOptions } from './api/accessibility.ts';
import type { PdfSource } from './api/inputs.ts';
import { getConfig } from './config.ts';
import { checkOptions } from './recipe/explain.ts';
import { named } from './runtime/open-input.ts';
import { readInput } from './runtime/read-input.ts';

/**
 * What a program can tell of how well people who use a screen reader can read a document: its title,
 * its language, its tags, the texts of its pictures, the order of its titles, the headers of its
 * tables, the names of its form fields, and its pages that are only a picture.
 *
 * It is not a certificate: a document without issues may still be hard to read, and only a person can
 * tell whether it follows a standard such as PDF/UA.
 *
 * @public
 */
export async function checkAccessibility(
  source: PdfSource,
  options: CheckAccessibilityOptions = {},
): Promise<AccessibilityReport> {
  checkOptions('checkAccessibility()', options, ['signal']);
  const { input, password } = named(source);
  const { bytes } = await readInput(input, getConfig().limits.maxInputBytes);
  const { openBackend } = await import('./runtime/open-document.ts');
  const backend = await openBackend(bytes, password);
  try {
    return (await backend.call({ method: 'accessibility' }, options.signal)) as AccessibilityReport;
  } finally {
    backend.close();
  }
}
