/**
 * What XFDF and PDF call the same things (ISO 19444-1).
 */

/** Library type, XFDF element and PDF subtype of the annotations exchanged. */
export const EXCHANGED = [
  ['highlight', 'highlight', 'Highlight'],
  ['underline', 'underline', 'Underline'],
  ['strikeout', 'strikeout', 'StrikeOut'],
  ['squiggly', 'squiggly', 'Squiggly'],
  ['note', 'text', 'Text'],
  ['freeText', 'freetext', 'FreeText'],
  ['ink', 'ink', 'Ink'],
  ['square', 'square', 'Square'],
  ['circle', 'circle', 'Circle'],
  ['line', 'line', 'Line'],
  ['polygon', 'polygon', 'Polygon'],
  ['polyLine', 'polyline', 'PolyLine'],
] as const;

export type ExchangedType = (typeof EXCHANGED)[number][0];

/** Names of the bits of `/F`, from bit 1. */
export const FLAGS = [
  'invisible',
  'hidden',
  'print',
  'nozoom',
  'norotate',
  'noview',
  'readonly',
  'locked',
  'togglenoview',
  'lockedcontents',
] as const;

export const ALIGNMENTS = ['left', 'centered', 'right'] as const;

export const LINE_ENDINGS: readonly string[] = [
  'None',
  'Square',
  'Circle',
  'Diamond',
  'OpenArrow',
  'ClosedArrow',
  'Butt',
  'ROpenArrow',
  'RClosedArrow',
  'Slash',
];

/** `{ stamp: 2, link: 1 }` → "2 stamp, 1 link". */
export function countList(counts: ReadonlyMap<string, number>): string {
  return [...counts].map(([type, count]) => `${count} ${type}`).join(', ');
}
