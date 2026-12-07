/**
 * Page coordinates.
 *
 * All lengths are PDF points (1/72 inch). The origin is the **top-left corner of the page as it
 * is displayed** (after the page's `/Rotate` and crop box are applied), x to the right, y down:
 * the same frame as the page thumbnails a user clicks on. Adapters convert to PDF user space.
 */

/** A length in PDF points (1/72 inch). @public */
export type Points = number;

/** A point in displayed-page coordinates. @public */
export interface Point {
  readonly x: Points;
  readonly y: Points;
}

/** A rectangle in displayed-page coordinates. @public */
export interface Rect extends Point {
  readonly width: Points;
  readonly height: Points;
}

/** CSS-like hex color: `#rgb`, `#rrggbb` or `#rrggbbaa`. @public */
export type Color = `#${string}`;

/** Named page sizes accepted wherever a page size is expected. @public */
export type PageSizeName = 'A3' | 'A4' | 'A5' | 'Letter' | 'Legal' | 'Tabloid';

/** A named page size or explicit dimensions in points. @public */
export type PageSize = PageSizeName | { readonly width: Points; readonly height: Points };

/** Page margins in points; a single number applies to all sides. @public */
export type Margins =
  | Points
  | {
      readonly top?: Points;
      readonly right?: Points;
      readonly bottom?: Points;
      readonly left?: Points;
    };

/** Nine-point anchor used to place stamps, watermarks and page numbers. @public */
export type Anchor =
  | 'top-left'
  | 'top'
  | 'top-right'
  | 'left'
  | 'center'
  | 'right'
  | 'bottom-left'
  | 'bottom'
  | 'bottom-right';
