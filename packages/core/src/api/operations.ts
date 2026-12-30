/**
 * Arguments of every pipeline operation.
 *
 * Core declares all of them so the fluent API is fully typed out of the box; the plugin that
 * implements an operation validates its arguments at run time (zod) and executes it. Running an
 * operation whose plugin is not registered fails with `UNSUPPORTED_OPERATION`.
 */
import type { Anchor, Color, Margins, PageSize, Point, Points, Rect } from './geometry.ts';
import type { BinaryInput, FontInput, ImageInput, PdfSource } from './inputs.ts';
import type { PageNumber, PageSelection } from './pages.ts';
import type { SecretRef } from './recipe.ts';

/** A secret value (password) given directly, or as a reference resolved by `runRecipe`. @public */
export type Secret = string | SecretRef;

// ─── pages (core) ────────────────────────────────────────────────────────────────────────────

/** @public */
export interface MergeOptions {
  /** Where to insert the other documents. Default: after the last page. */
  readonly at?: 'start' | 'end' | { readonly after: PageNumber };
  /** Keep the bookmarks of every document (nested under one entry per file). Default `true`. */
  readonly bookmarks?: boolean;
}

/** How to cut a document into several PDFs. @public */
export type SplitOptions =
  | { readonly ranges: readonly PageSelection[] }
  | { readonly every: number }
  | { readonly maxBytes: number }
  | { readonly byBookmarks: { readonly level?: number } };

/** @public */
export interface SplitNaming {
  /**
   * File name of each part, without extension. Placeholders: `{name}` (input file name when
   * known, else `document`), `{index}` (1-based), `{from}`, `{to}`. Default `'{name}-{index}'`.
   */
  readonly fileName?: string;
}

/** @public */
export interface RemoveBlankPagesOptions {
  /** Pages to look at. Default: all. */
  readonly pages?: PageSelection;
}

/** Clockwise rotation added to the current rotation of each page. @public */
export type RotationDegrees = 90 | 180 | 270 | -90 | -180 | -270;

/** @public */
export interface RotateOptions {
  readonly pages?: PageSelection;
  readonly degrees: RotationDegrees;
}

/** @public */
export interface DuplicateOptions {
  readonly pages: PageSelection;
  /** How many copies to insert after each selected page. Default 1. */
  readonly copies?: number;
}

/** @public */
export interface InsertBlankOptions {
  /** Insert after this page; `0` inserts before the first page. Default: after the last page. */
  readonly after?: PageNumber;
  /** Default 1. */
  readonly count?: number;
  /** Default: same size as the neighbouring page. */
  readonly size?: PageSize;
}

/** Several pages on each sheet. @public */
export interface NUpOptions {
  readonly perSheet: 2 | 4 | 6 | 9 | 16;
  /**
   * Default: the size of the first page. That size and the named ones are turned the way that
   * draws the first page largest (landscape for 2 portrait pages); `{ width, height }` is used as
   * given.
   */
  readonly sheetSize?: PageSize;
  /** Order of the pages in a row. Default `'ltr'`; `'rtl'` starts from the right. */
  readonly direction?: 'ltr' | 'rtl';
  /** Around the pages. Default 0. */
  readonly margin?: Points;
  /** Between the pages. Default 0. */
  readonly gap?: Points;
  /** Color of a thin frame around each page. Default: none. */
  readonly border?: Color;
}

/** Two pages on each side of a sheet, ordered to be folded into a booklet. @public */
export interface BookletOptions {
  /** Default: two first pages side by side. Named sizes are turned to landscape. */
  readonly sheetSize?: PageSize;
  /** Side of the spine. Default `'left'`; `'right'` for languages read from right to left. */
  readonly binding?: 'left' | 'right';
  /** Around each sheet. Default 0. */
  readonly margin?: Points;
  /** Space on each side of the fold. Default 0. */
  readonly gutter?: Points;
}

/** What to keep of each page: an area, or all but some margins. @public */
export type CropOptions = { readonly pages?: PageSelection } & (
  | {
      /** Area to keep. The part outside the page is ignored. */
      readonly area: Rect;
    }
  | {
      /** Widths to cut from the sides of the page. */
      readonly margins: Margins;
    }
);

/** @public */
export interface ResizeOptions {
  readonly pages?: PageSelection;
  /** New size. Named sizes are turned to landscape for a landscape page. */
  readonly size: PageSize;
  /**
   * `'fit'` (default) enlarges or reduces what the page shows to the new size, keeping its
   * proportions; `'none'` keeps it at its size, and cuts what goes past the edges. It is centered
   * either way.
   */
  readonly scale?: 'fit' | 'none';
}

/** Document information dictionary + XMP. `null` removes a field. @public */
export interface MetadataPatch {
  readonly title?: string | null;
  readonly author?: string | null;
  readonly subject?: string | null;
  /** A keyword may hold spaces. A comma or a semicolon separates two keywords. */
  readonly keywords?: readonly string[] | null;
  readonly creator?: string | null;
  readonly producer?: string | null;
  readonly creationDate?: Date | null;
  readonly modificationDate?: Date | null;
  /** Main language of the document, such as `'fr'` or `'en-GB'`: screen readers follow it. */
  readonly language?: string | null;
}

// ─── create (core) ───────────────────────────────────────────────────────────────────────────

/** @public */
export interface FromImagesOptions {
  /** `'image'` makes each page exactly the image size (default). */
  readonly pageSize?: PageSize | 'image';
  readonly orientation?: 'auto' | 'portrait' | 'landscape';
  readonly margin?: Margins;
  /** How the image fills the area inside the margins. Default `'contain'`. */
  readonly fit?: 'contain' | 'cover' | 'stretch';
}

// ─── content (core) ──────────────────────────────────────────────────────────────────────────

/** The 14 standard PDF fonts: no embedding, Windows-1252 characters only. @public */
export type StandardFont =
  | 'Helvetica'
  | 'Helvetica-Bold'
  | 'Helvetica-Oblique'
  | 'Helvetica-BoldOblique'
  | 'Times-Roman'
  | 'Times-Bold'
  | 'Times-Italic'
  | 'Times-BoldItalic'
  | 'Courier'
  | 'Courier-Bold'
  | 'Courier-Oblique'
  | 'Courier-BoldOblique'
  | 'Symbol'
  | 'ZapfDingbats';

/** @public */
export interface TextStyle {
  /** Standard font name or font file to embed (subset). Default `'Helvetica'`. */
  readonly font?: StandardFont | { readonly file: FontInput };
  /** Default 12. */
  readonly size?: Points;
  /** Default `'#000000'`. */
  readonly color?: Color;
  /** 0–1. Default 1. */
  readonly opacity?: number;
}

/**
 * Text drawn on pages. Characters the font cannot write fail with `INVALID_ARGUMENT`, naming the
 * character: the standard fonts only cover Windows-1252; pass a font file for other scripts.
 *
 * @public
 */
export interface AddTextOptions extends TextStyle {
  /** `\n` starts a new line. */
  readonly text: string;
  /** Default all. */
  readonly pages?: PageSelection;
  /**
   * Top of the first line. Its `x` is the left edge of the lines, or with `align` and no
   * `maxWidth`, where they are centered or end.
   */
  readonly at: Point;
  /** Wrap between words inside this width (`align` then aligns in that width). */
  readonly maxWidth?: Points;
  /** Distance between baselines, as a multiple of `size`. Default 1.2. */
  readonly lineHeight?: number;
  /** Default `'left'`. */
  readonly align?: 'left' | 'center' | 'right';
  /** Degrees, clockwise, around `at`. */
  readonly rotate?: number;
}

/** A JPEG, PNG or WebP image drawn on pages, stored once in the file. @public */
export interface AddImageOptions {
  readonly image: ImageInput;
  /** Default all. */
  readonly pages?: PageSelection;
  /**
   * Top-left corner. Give `width` or `height` to keep the image ratio, both to stretch it,
   * neither for its size at 96 dpi.
   */
  readonly at: Point & { readonly width?: Points; readonly height?: Points };
  readonly opacity?: number;
}

/** @public */
export type Shape =
  | ({ readonly type: 'rectangle' } & Rect)
  | ({ readonly type: 'ellipse' } & Rect)
  | { readonly type: 'line'; readonly from: Point; readonly to: Point };

/** @public */
export interface AddShapeOptions {
  readonly shape: Shape;
  /** Default all. */
  readonly pages?: PageSelection;
  /** Outline color. Without `stroke` nor `fill`: a black outline. */
  readonly stroke?: Color;
  /** Default 1. */
  readonly strokeWidth?: Points;
  readonly fill?: Color;
  /** 0–1. Default 1. */
  readonly opacity?: number;
}

/**
 * Text (default size 60) or an image (default width: half the page) repeated on pages.
 *
 * @public
 */
export type WatermarkOptions = (
  ({ readonly text: string } & TextStyle) | { readonly image: ImageInput; readonly width?: Points }
) & {
  /** Default all. */
  readonly pages?: PageSelection;
  /** Default `'center'`. */
  readonly position?: Anchor;
  /** Degrees, clockwise. Default -45 for text, so that it rises to the right; 0 for images. */
  readonly rotate?: number;
  /** Default 0.3. */
  readonly opacity?: number;
  /** Draw behind the existing content. Default `false`. */
  readonly behind?: boolean;
};

/** @public */
export interface PageNumbersOptions extends TextStyle {
  /** Pages that get a number. Default all. */
  readonly pages?: PageSelection;
  /**
   * Placeholders `{page}` and `{total}`, the number shown on the last numbered page. Default
   * `'{page}'`.
   */
  readonly format?: string;
  /** Default `'bottom'`. */
  readonly position?: Anchor;
  /** Number shown on the first selected page. Default: its real page number. */
  readonly start?: number;
  /** Distance from the page edges. Default 36 (half an inch). */
  readonly margin?: Points;
}

/** An identifier on every page, such as `ACME-000001`, for legal documents. @public */
export interface BatesOptions extends TextStyle {
  /** Pages that get a number; they are numbered without gaps. Default all. */
  readonly pages?: PageSelection;
  /** Written before the number, e.g. `'ACME-'`. Default none. */
  readonly prefix?: string;
  /** Written after the number. Default none. */
  readonly suffix?: string;
  /** Number of the first stamped page. Default 1. */
  readonly start?: number;
  /**
   * Pad the number with zeros to this many digits. Default 6. Longer numbers are written in full
   * (`BATES_DIGITS_EXCEEDED` warning).
   */
  readonly digits?: number;
  /** Default `'bottom-right'`. */
  readonly position?: Anchor;
  /** Distance from the page edges. Default 36 (half an inch). */
  readonly margin?: Points;
}

/** @public */
export interface HeaderFooterOptions extends TextStyle {
  /** Default all. */
  readonly pages?: PageSelection;
  /**
   * Placeholders `{page}`, `{total}` (the document's page count), `{date}` (today, `YYYY-MM-DD`,
   * local time) and `{title}` (the document title).
   */
  readonly header?: { readonly left?: string; readonly center?: string; readonly right?: string };
  /** Same placeholders as `header`. */
  readonly footer?: { readonly left?: string; readonly center?: string; readonly right?: string };
  /** Distance from the page edges. Default 36 (half an inch). */
  readonly margin?: Points;
}

/** @public */
export interface AddLinkOptions {
  readonly page: PageNumber;
  readonly area: Rect;
  /**
   * A web address (`http:`, `https:`, `mailto:` or `tel:`, never opened by the library), or a page
   * of the document.
   */
  readonly to: { readonly url: string } | { readonly page: PageNumber };
}

// ─── annotate (@pdfbastion/annotate) ─────────────────────────────────────────────────────────

/**
 * An annotation to add. Coordinates are those of the content operations: points from the
 * top-left corner of the displayed page. The library draws each annotation's appearance, so all
 * viewers show it the same way.
 *
 * - `highlight`, `underline`, `strikeout`: over text areas (one rectangle per line). Default
 *   colors: yellow for highlights (multiplied with the page, so the text stays readable), red for
 *   the others. `note` is the comment viewers show with it.
 * - `note`: a 20 × 20 note icon whose top-left corner is `at`; viewers open `text` on click.
 * - `freeText`: text written in `area`, wrapped to its width (default Helvetica 12, black).
 * - `ink`: freehand lines through the points of each path (default black, 2 points wide).
 * - `stamp`: an image (JPEG, PNG or WebP) fitted in `area`, ratio kept, centered.
 *
 * Texts (`note`, `text` of a note) may use any script; `freeText` follows the rules of
 * `addText` for its font.
 *
 * @public
 */
export type AnnotationInput =
  | {
      readonly type: 'highlight' | 'underline' | 'strikeout';
      readonly page: PageNumber;
      readonly areas: readonly Rect[];
      readonly color?: Color;
      readonly note?: string;
    }
  | { readonly type: 'note'; readonly page: PageNumber; readonly at: Point; readonly text: string }
  | ({
      readonly type: 'freeText';
      readonly page: PageNumber;
      readonly area: Rect;
      readonly text: string;
    } & TextStyle)
  | {
      readonly type: 'ink';
      readonly page: PageNumber;
      readonly paths: readonly (readonly Point[])[];
      readonly color?: Color;
      readonly width?: Points;
    }
  | {
      readonly type: 'stamp';
      readonly page: PageNumber;
      readonly area: Rect;
      readonly image: ImageInput;
    };

/**
 * Which annotations `removeAnnotations` removes: all by default; given criteria must all match.
 * Form fields are never removed (use `flattenForm`), and popups go with their annotation.
 *
 * @public
 */
export interface AnnotationFilter {
  /** Default all. */
  readonly pages?: PageSelection;
  /**
   * `highlight`, `underline`, `strikeout`, `squiggly`, `note`, `freeText`, `ink`, `stamp`,
   * `link`, `square`, `circle`, `line`, `polygon`, `polyLine`, `fileAttachment`… (the PDF
   * subtype with a lowercase first letter; `/Text` is `note`).
   */
  readonly types?: readonly string[];
  /**
   * Ids from `PdfDocument.annotations()`: `<object number>-<generation>`, or
   * `p<page>-<index>` for an annotation stored inside its page. Ids not found give the
   * `ANNOTATION_NOT_FOUND` warning.
   */
  readonly ids?: readonly string[];
}

/** @public */
export interface ImportXfdfOptions {
  /** The content of an XFDF file, from `exportXfdf()` or another application. */
  readonly xfdf: string;
  /**
   * An annotation of the document with the same name as an imported one is replaced by it, so a
   * file can be imported again after changes. `false` keeps both. Default `true`.
   */
  readonly replace?: boolean;
}

// ─── forms & sign (@pdfbastion/forms) ────────────────────────────────────────────────────────

/**
 * A form field to create. Areas are in points from the top-left corner of the displayed page.
 * Values follow the same rules as `fillForm`.
 *
 * @public
 */
export type FormFieldInput = {
  /**
   * Unique name; dots make groups (`'address.city'`). A name already in the form fails with
   * `FORM_FIELD_EXISTS`.
   */
  readonly name: string;
  /** Must be filled before the form is submitted. Default `false`. */
  readonly required?: boolean;
  /** The reader cannot change the value. Default `false`. */
  readonly readOnly?: boolean;
  /** Shown on hover, and read by screen readers instead of the name. */
  readonly tooltip?: string;
} & (
  | {
      readonly type: 'text';
      readonly page: PageNumber;
      readonly area: Rect;
      readonly value?: string;
      /** Allow several lines. Default `false`. */
      readonly multiline?: boolean;
      /** Largest number of characters. */
      readonly maxLength?: number;
      /** Default: one line is fitted in the area, several lines are written at 12. */
      readonly fontSize?: Points;
    }
  | {
      readonly type: 'checkbox';
      readonly page: PageNumber;
      readonly area: Rect;
      readonly checked?: boolean;
    }
  | {
      readonly type: 'radio';
      /** One button per option; at most one can be selected. */
      readonly options: readonly {
        readonly value: string;
        readonly page: PageNumber;
        readonly area: Rect;
      }[];
      readonly selected?: string;
    }
  | {
      readonly type: 'dropdown';
      readonly page: PageNumber;
      readonly area: Rect;
      readonly options: readonly string[];
      readonly value?: string;
      /** Accept a value that is not in `options`. Default `false`. */
      readonly editable?: boolean;
    }
  | {
      readonly type: 'listbox';
      readonly page: PageNumber;
      readonly area: Rect;
      readonly options: readonly string[];
      readonly values?: readonly string[];
      /** Allow several selected options. Default `false`. */
      readonly multiple?: boolean;
    }
  /** An empty field, to be signed in a PDF reader or a signing service. */
  | { readonly type: 'signature'; readonly page: PageNumber; readonly area: Rect }
);

/**
 * Values read from a form, by field name: a string for text, radio buttons and dropdowns, a boolean
 * for a checkbox, a list of options for a list box.
 *
 * @public
 */
export type FormValues = Readonly<Record<string, string | boolean | readonly string[]>>;

/**
 * Values to write, by field name: those of `FormValues`, or `null` to clear the field, whatever its
 * type. A list box with one choice also takes a string.
 *
 * @public
 */
export type FormValuesInput = Readonly<Record<string, FormValues[string] | null>>;

/** @public */
export interface FillFormOptions {
  /** Unknown field names throw `FORM_FIELD_NOT_FOUND` unless `true`. Default `false`. */
  readonly ignoreUnknownFields?: boolean;
  /** Flatten the form after filling. Default `false`. */
  readonly flatten?: boolean;
}

/**
 * A visible signature: an image or a typed name in an area. It is not a digital (cryptographic)
 * signature.
 *
 * @public
 */
export interface SignVisualOptions {
  /**
   * An image, fitted in the area (ratio kept) and centered, or a typed name, centered, in
   * Times-Italic by default and sized to fill the area unless `size` is given.
   */
  readonly signature: { readonly image: ImageInput } | ({ readonly text: string } & TextStyle);
  /** Pages to sign. */
  readonly pages: PageSelection;
  readonly area: Rect;
  /**
   * Today's date, centered under the area in Helvetica 10, as `Intl.DateTimeFormat` writes it.
   * Default locale `'en-US'`, style `'long'`.
   */
  readonly date?: boolean | { readonly locale?: string; readonly style?: 'short' | 'long' };
  /**
   * Also add these initials on every other page, at `position` (default `'bottom-right'`), 36
   * points from the edges, in Times-Italic 12 by default.
   */
  readonly initials?: { readonly text: string; readonly position?: Anchor } & TextStyle;
}

// ─── secure (@pdfbastion/secure) ─────────────────────────────────────────────────────────────

/** @public */
export interface Permissions {
  readonly print?: boolean | 'low-resolution';
  readonly copy?: boolean;
  readonly modify?: boolean;
  readonly annotate?: boolean;
  readonly fillForms?: boolean;
  readonly assemble?: boolean;
  readonly accessibility?: boolean;
}

/** @public */
export interface ProtectOptions {
  /** Required to open the document. */
  readonly userPassword?: Secret;
  /** Required to change permissions. Default: a random password (permissions then fixed). */
  readonly ownerPassword?: Secret;
  readonly permissions?: Permissions;
  /** Default `'aes-256'`. */
  readonly algorithm?: 'aes-256' | 'aes-128';
}

/** Kinds of personal data the library can find. @public */
export type PersonalDataType =
  | 'email'
  | 'phone'
  | 'iban'
  | 'credit-card'
  | 'fr-nir'
  | 'fr-siret'
  | 'fr-siren'
  | 'es-dni'
  | 'es-nie'
  | 'pt-nif'
  | 'br-cpf'
  | 'de-steuer-id'
  | 'gb-nino'
  | 'us-ssn'
  | 'date-of-birth';

/** @public */
export interface RedactOptions {
  /** Areas to remove, per page. */
  readonly areas?: readonly { readonly page: PageNumber; readonly area: Rect }[];
  /** Exact strings to remove wherever they appear. */
  readonly text?: readonly string[];
  /** Patterns to remove (JavaScript RegExp, serialized as source + flags in recipes). */
  readonly patterns?: readonly RegExp[];
  /** Personal data to detect and remove. */
  readonly detect?: readonly PersonalDataType[];
  /** Fill color of the redaction boxes. Default `'#000000'`. */
  readonly fill?: Color;
  /** Text drawn in each box, e.g. `'[REDACTED]'`. */
  readonly overlayText?: string;
}

/**
 * What `sanitize()` removes. Every flag defaults to `true`, except `links`: links are a visible part
 * of the document.
 *
 * @public
 */
export interface SanitizeOptions {
  readonly metadata?: boolean;
  readonly javascript?: boolean;
  readonly attachments?: boolean;
  readonly hiddenLayers?: boolean;
  readonly formActions?: boolean;
  /** Default `false`. */
  readonly links?: boolean;
  readonly thumbnails?: boolean;
  readonly privateData?: boolean;
}

// ─── optimize (@pdfbastion/optimize) ─────────────────────────────────────────────────────────

/** @public */
export interface CompressOptions {
  /** Preset. Default `'balanced'`. */
  readonly level?: 'light' | 'balanced' | 'strong';
  /** Downsample images above this resolution. Preset decides when omitted. */
  readonly imageDpi?: number;
  /** JPEG quality 1–100. Preset decides when omitted. */
  readonly imageQuality?: number;
}

// ─── ocr (@pdfbastion/ocr) ───────────────────────────────────────────────────────────────────

/** @public */
export interface OcrOptions {
  /**
   * Content of the Tesseract language file to read with, such as `fra.traineddata`. The library
   * ships none and downloads none: the docs say where to get them.
   */
  readonly language: BinaryInput;
  /** Default: every page. */
  readonly pages?: PageSelection;
  /**
   * Also read the pages that already have text, and add only the words that are missing. Default
   * `false`: these pages are skipped, with an `OCR_PAGE_SKIPPED` warning.
   */
  readonly force?: boolean;
  /**
   * Resolution the pages are read at, 72 to 600. Default: that of the scan (a multiple or a
   * fraction of it when it is very low or very high), or 300 for pages that are not scans. Very
   * large pages are read at less.
   */
  readonly dpi?: number;
}

// ─── structure (core) ────────────────────────────────────────────────────────────────────────

/** Pages numbered together, from `from` to the next range. @public */
export interface PageLabelRange {
  readonly from: PageNumber;
  /**
   * Default `'decimal'`. Letters go A to Z, then AA to ZZ, then AAA… `'none'` shows the prefix
   * alone.
   */
  readonly style?:
    'decimal' | 'lowerRoman' | 'upperRoman' | 'lowerLetters' | 'upperLetters' | 'none';
  /** Text before the number, e.g. `'A-'`. */
  readonly prefix?: string;
  /** Number of the first page of the range. Default 1. */
  readonly start?: number;
}

/** Give `show`, `hide` or both. @public */
export interface SetLayersOptions {
  /**
   * Names or ids (`doc.layers()`) of the layers to show. A name shared by several layers changes
   * them all. In a group where only one layer shows at a time, the others are hidden.
   */
  readonly show?: readonly string[];
  /** Names or ids of the layers to hide. */
  readonly hide?: readonly string[];
}

/** @public */
export interface BookmarkInput {
  readonly title: string;
  readonly page: PageNumber;
  readonly children?: readonly BookmarkInput[];
}

/** @public */
export interface AttachmentInput {
  readonly file: BinaryInput;
  readonly name: string;
  readonly description?: string;
  readonly mimeType?: string;
}

/**
 * A text: a file, as everywhere in the library (a string is a path, in Node.js), or the text
 * itself, as `{ text }`. Files are read as UTF-8, or UTF-16 when they say so.
 *
 * @public
 */
export type TextSource = BinaryInput | { readonly text: string };

/** What `fromText()` and `fromMarkdown()` share. @public */
export interface TextPageOptions {
  /** Default `'A4'`. For landscape pages, give a width and a height. */
  readonly pageSize?: PageSize;
  /** Default 56 points. */
  readonly margin?: Margins;
  /** Size of the text. Headings and code follow it. Default 11. */
  readonly fontSize?: Points;
  /**
   * What to do with a character that the font lacks: fail with `INVALID_ARGUMENT` (default), or
   * write `?` in its place, with a `CHARACTERS_REPLACED` warning. Arabic, Hebrew and the scripts of
   * India are never written, whatever the font: the library does not shape them yet.
   */
  readonly missingCharacters?: 'error' | 'replace';
}

/** @public */
export interface FromTextOptions extends TextPageOptions {
  /** Default `'Helvetica'`. `'Courier'` keeps columns aligned. */
  readonly font?: StandardFont | { readonly file: FontInput };
}

/** @public */
export interface FromMarkdownOptions extends TextPageOptions {
  /**
   * Font files, for other scripts than Latin ones. A style left out uses the closest one given.
   * Default: Helvetica, and Courier for code.
   */
  readonly fonts?: {
    readonly regular: FontInput;
    readonly bold?: FontInput;
    readonly italic?: FontInput;
    readonly boldItalic?: FontInput;
    readonly code?: FontInput;
  };
  /**
   * The images of the text, by the address it gives them: `{ 'logo.png': file }`. Nothing is
   * downloaded: for an image left out, its alternative text is written, with an
   * `IMAGE_NOT_INCLUDED` warning.
   */
  readonly images?: Readonly<Record<string, ImageInput>>;
  /** Make a bookmark of each heading. Default `true`. */
  readonly bookmarks?: boolean;
}

/** @public */
export interface FromSVGOptions extends FromImagesOptions {
  /**
   * Font files for the texts, whatever fonts the drawing names. A style left out uses the closest
   * one given, and `code` serves for monospace families. Default: Helvetica, Times or Courier,
   * whichever is closest to the font named.
   */
  readonly fonts?: FromMarkdownOptions['fonts'];
  /**
   * The images that are not inside the drawing, by the address it gives them:
   * `{ 'logo.png': file }`. Nothing is downloaded: an image left out is not drawn, with an
   * `IMAGE_NOT_INCLUDED` warning.
   */
  readonly images?: Readonly<Record<string, ImageInput>>;
  /** As in `fromText()`: fail (default), or write `?` in place of what the font lacks. */
  readonly missingCharacters?: 'error' | 'replace';
}

/**
 * Every operation and its arguments, keyed by recipe op name. Third-party plugins add theirs
 * through declaration merging; core-provided names are reserved.
 *
 * @public
 */
export interface OperationArgs {
  fromText: { readonly source: BinaryInput } & FromTextOptions;
  fromMarkdown: { readonly source: BinaryInput } & FromMarkdownOptions;
  fromSVG: { readonly source: BinaryInput } & FromSVGOptions;
  fromImages: { readonly images: readonly ImageInput[] } & FromImagesOptions;
  merge: { readonly inputs: readonly PdfSource[] } & MergeOptions;
  split: SplitOptions & SplitNaming;
  extractPages: { readonly pages: PageSelection };
  removePages: { readonly pages: PageSelection };
  removeBlankPages: RemoveBlankPagesOptions;
  reorder: { readonly order: readonly PageNumber[] };
  rotate: RotateOptions;
  duplicate: DuplicateOptions;
  insertBlank: InsertBlankOptions;
  nUp: NUpOptions;
  booklet: BookletOptions;
  crop: CropOptions;
  resize: ResizeOptions;
  setMetadata: MetadataPatch;
  repair: Record<string, never>;
  addText: AddTextOptions;
  addImage: AddImageOptions;
  addShape: AddShapeOptions;
  watermark: WatermarkOptions;
  pageNumbers: PageNumbersOptions;
  bates: BatesOptions;
  headerFooter: HeaderFooterOptions;
  addLink: AddLinkOptions;
  setBookmarks: { readonly bookmarks: readonly BookmarkInput[] };
  setLayers: SetLayersOptions;
  setPageLabels: { readonly ranges: readonly PageLabelRange[] };
  addAttachment: AttachmentInput;
  removeAttachments: { readonly names?: readonly string[] };
  addAnnotations: { readonly annotations: readonly AnnotationInput[] };
  removeAnnotations: AnnotationFilter;
  flattenAnnotations: { readonly pages?: PageSelection };
  importXfdf: ImportXfdfOptions;
  addFormFields: { readonly fields: readonly FormFieldInput[] };
  fillForm: { readonly values: FormValuesInput } & FillFormOptions;
  flattenForm: Record<string, never>;
  signVisual: SignVisualOptions;
  protect: ProtectOptions;
  unlock: Record<string, never>;
  redact: RedactOptions;
  sanitize: SanitizeOptions;
  compress: CompressOptions;
  grayscale: Record<string, never>;
  ocr: OcrOptions;
}

/** Name of a pipeline operation, as stored in recipes. @public */
export type OpName = Extract<keyof OperationArgs, string>;
