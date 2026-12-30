/**
 * Warnings: what a run did differently from what was asked, without failing. Like errors, messages
 * are English and meant for developers; applications translate by `code`.
 */

/**
 * Stable codes of the warnings given to `onWarning`, official plugins included. Adding a code is a
 * minor change; removing or renaming one is breaking.
 *
 * @public
 */
export const WARNING_CODES = [
  'ANNOTATIONS_NOT_KEPT',
  'ANNOTATION_NOT_DRAWN',
  'ANNOTATION_NOT_EXCHANGED',
  'ANNOTATION_NOT_FLATTENED',
  'ANNOTATION_NOT_FOUND',
  'ATTACHMENTS_NOT_REDACTED',
  'BATES_DIGITS_EXCEEDED',
  'CHARACTERS_REPLACED',
  'COLORS_NOT_CONVERTED',
  'ENCRYPTION_REMOVED',
  'FORM_FIELDS_NOT_DUPLICATED',
  'FORM_FIELD_RENAMED',
  'FORM_VALUES_IGNORED',
  'HTML_IGNORED',
  'IMAGES_NOT_COMPRESSED',
  'IMAGES_REMOVED',
  'IMAGE_NOT_EXTRACTED',
  'IMAGE_NOT_INCLUDED',
  'IMAGE_PAGES_IGNORED',
  'JAVASCRIPT_REMOVED',
  'LAYER_NOT_FOUND',
  'NO_BOOKMARKS',
  'OCR_NO_TEXT',
  'OCR_PAGE_SKIPPED',
  'PART_TOO_LARGE',
  'REDACTED_OUTSIDE_PAGES',
  'REPAIR_INCOMPLETE',
  'SIGNATURES_REMOVED',
  'SVG_PARTS_IGNORED',
  'TEXT_IN_IMAGES',
  'WORKERS_UNAVAILABLE',
  'XFA_REMOVED',
  'XMP_METADATA_NOT_UPDATED',
] as const;

/** @public */
export type WarningCode = (typeof WARNING_CODES)[number];

/** Message of `JAVASCRIPT_REMOVED`, given by the save. @internal */
export const JAVASCRIPT_REMOVED_MESSAGE =
  'The JavaScript of the document was removed: form calculations and buttons that used it no longer work. The option keepJavaScript keeps it.';
