/**
 * Argument schemas of the operations implemented by `@pdfbastion/core` (recipe/JSON form).
 */
import * as z from 'zod/mini';

import type { Anchor } from '../api/geometry.ts';
import {
  colorSchema,
  inputRefSchema,
  type JsonMargins,
  type JsonPageSelection,
  type JsonPageSize,
  marginsSchema,
  pageNumberSchema,
  pageSelectionSchema,
  pageSizeSchema,
} from '../recipe/schema.ts';
import {
  anchorSchema,
  angleSchema,
  coordinateSchema,
  fontSchema,
  type JsonFont,
  type JsonPoint,
  type JsonRect,
  type JsonTextStyle,
  lengthSchema,
  marginSchema,
  opacitySchema,
  pointSchema,
  rectSchema,
  rectShape,
  textSchema,
  textStyleShape,
} from './content-schemas.ts';

type Opt<T> = T | undefined;
type Naming = { fileName?: Opt<string> };
type Pages = { pages?: Opt<JsonPageSelection> };
type Slots = { left?: Opt<string>; center?: Opt<string>; right?: Opt<string> };
interface TextPages {
  pageSize?: Opt<JsonPageSize>;
  margin?: Opt<JsonMargins>;
  fontSize?: Opt<number>;
  missingCharacters?: Opt<'error' | 'replace'>;
}
type NullableText = Opt<string | null>;

/** Validated arguments of the core operations (recipe/JSON form). @internal */
export interface CoreArgsMap {
  fromImages: {
    images: { $input: string }[];
    pageSize?: Opt<JsonPageSize | 'image'>;
    orientation?: Opt<'auto' | 'portrait' | 'landscape'>;
    margin?: Opt<JsonMargins>;
    fit?: Opt<'contain' | 'cover' | 'stretch'>;
  };
  fromText: TextPages & { source: { $input: string }; font?: Opt<JsonFont> };
  fromMarkdown: TextPages & {
    source: { $input: string };
    fonts?: Opt<{
      regular: { $input: string };
      bold?: Opt<{ $input: string }>;
      italic?: Opt<{ $input: string }>;
      boldItalic?: Opt<{ $input: string }>;
      code?: Opt<{ $input: string }>;
    }>;
    images?: Opt<Record<string, { $input: string }>>;
    bookmarks?: Opt<boolean>;
  };
  fromSVG: Omit<CoreArgsMap['fromImages'], 'images'> &
    Pick<CoreArgsMap['fromMarkdown'], 'source' | 'fonts' | 'images' | 'missingCharacters'>;
  merge: {
    inputs: { $input: string }[];
    at?: Opt<'start' | 'end' | { after: number }>;
    bookmarks?: Opt<boolean>;
  };
  split:
    | ({ ranges: JsonPageSelection[] } & Naming)
    | ({ every: number } & Naming)
    | ({ maxBytes: number } & Naming)
    | ({ byBookmarks: { level?: Opt<number> } } & Naming);
  extractPages: { pages: JsonPageSelection };
  removePages: { pages: JsonPageSelection };
  removeBlankPages: Pages;
  reorder: { order: number[] };
  rotate: { pages?: Opt<JsonPageSelection>; degrees: 90 | 180 | 270 | -90 | -180 | -270 };
  duplicate: { pages: JsonPageSelection; copies?: Opt<number> };
  insertBlank: { after?: Opt<number>; count?: Opt<number>; size?: Opt<JsonPageSize> };
  nUp: {
    perSheet: 2 | 4 | 6 | 9 | 16;
    sheetSize?: Opt<JsonPageSize>;
    direction?: Opt<'ltr' | 'rtl'>;
    margin?: Opt<number>;
    gap?: Opt<number>;
    border?: Opt<`#${string}`>;
  };
  booklet: {
    sheetSize?: Opt<JsonPageSize>;
    binding?: Opt<'left' | 'right'>;
    margin?: Opt<number>;
    gutter?: Opt<number>;
  };
  crop: Pages & { area?: Opt<JsonRect>; margins?: Opt<JsonMargins> };
  resize: Pages & { size: JsonPageSize; scale?: Opt<'fit' | 'none'> };
  setMetadata: {
    title?: NullableText;
    author?: NullableText;
    subject?: NullableText;
    keywords?: Opt<string[] | null>;
    creator?: NullableText;
    producer?: NullableText;
    creationDate?: NullableText;
    modificationDate?: NullableText;
    language?: NullableText;
  };
  addText: JsonTextStyle &
    Pages & {
      text: string;
      at: JsonPoint;
      maxWidth?: Opt<number>;
      lineHeight?: Opt<number>;
      align?: Opt<'left' | 'center' | 'right'>;
      rotate?: Opt<number>;
    };
  addImage: Pages & {
    image: { $input: string };
    at: JsonPoint & { width?: Opt<number>; height?: Opt<number> };
    opacity?: Opt<number>;
  };
  addShape: Pages & {
    shape:
      | ({ type: 'rectangle' } & JsonRect)
      | ({ type: 'ellipse' } & JsonRect)
      | { type: 'line'; from: JsonPoint; to: JsonPoint };
    stroke?: Opt<`#${string}`>;
    strokeWidth?: Opt<number>;
    fill?: Opt<`#${string}`>;
    opacity?: Opt<number>;
  };
  watermark: (
    ({ text: string } & JsonTextStyle) | { image: { $input: string }; width?: Opt<number> }
  ) &
    Pages & {
      position?: Opt<Anchor>;
      rotate?: Opt<number>;
      opacity?: Opt<number>;
      behind?: Opt<boolean>;
    };
  pageNumbers: JsonTextStyle &
    Pages & {
      format?: Opt<string>;
      position?: Opt<Anchor>;
      start?: Opt<number>;
      margin?: Opt<number>;
    };
  bates: JsonTextStyle &
    Pages & {
      prefix?: Opt<string>;
      suffix?: Opt<string>;
      start?: Opt<number>;
      digits?: Opt<number>;
      position?: Opt<Anchor>;
      margin?: Opt<number>;
    };
  headerFooter: JsonTextStyle &
    Pages & {
      header?: Opt<Slots>;
      footer?: Opt<Slots>;
      margin?: Opt<number>;
    };
  addLink: { page: number; area: JsonRect; to: { url: string } | { page: number } };
  setBookmarks: { bookmarks: JsonBookmark[] };
  setLayers: { show?: Opt<string[]>; hide?: Opt<string[]> };
  setPageLabels: { ranges: JsonPageLabelRange[] };
  addAttachment: {
    file: { $input: string };
    name: string;
    description?: Opt<string>;
    mimeType?: Opt<string>;
  };
  removeAttachments: { names?: Opt<string[]> };
}

/** @internal */
export interface JsonPageLabelRange {
  from: number;
  style?: Opt<'decimal' | 'lowerRoman' | 'upperRoman' | 'lowerLetters' | 'upperLetters' | 'none'>;
  prefix?: Opt<string>;
  start?: Opt<number>;
}

/** A bookmark as it appears in recipes. @internal */
export interface JsonBookmark {
  title: string;
  page: number;
  children?: Opt<JsonBookmark[]>;
}

const bookmarkSchema: z.core.$ZodType<JsonBookmark> = z.strictObject({
  title: z.string().check(z.maxLength(1000)),
  page: pageNumberSchema,
  get children() {
    return z.optional(z.array(bookmarkSchema).check(z.maxLength(10_000)));
  },
});

const layerKeys = z.array(z.string()).check(z.minLength(1), z.maxLength(10_000));
const fileName = { fileName: z.optional(z.string().check(z.minLength(1), z.maxLength(200))) };
const isoDate = z
  .string()
  .check(z.refine((s) => !Number.isNaN(Date.parse(s)), { message: 'Expected an ISO 8601 date' }));
const nullableText = z.optional(z.nullable(z.string()));

const watermarkShape = {
  pages: z.optional(pageSelectionSchema),
  position: z.optional(anchorSchema),
  rotate: z.optional(angleSchema),
  behind: z.optional(z.boolean()),
};

/** Text around a Bates number: one line. */
const batesAffix = z.optional(
  z
    .string()
    .check(z.maxLength(100), z.regex(/^[^\r\n]*$/, { message: 'Expected a text on one line' })),
);

const LINK_PROTOCOLS = ['http:', 'https:', 'mailto:', 'tel:'];

/** Addresses a link may open: a script or a local file has no place in a document link. */
const linkUrlSchema = z.string().check(
  z.maxLength(2000),
  z.refine((url) => URL.canParse(url) && LINK_PROTOCOLS.includes(new URL(url).protocol), {
    message: 'Expected a full http:, https:, mailto: or tel: address',
  }),
);

const slotsSchema = z.strictObject({
  left: z.optional(z.string()),
  center: z.optional(z.string()),
  right: z.optional(z.string()),
});

function hasText(slots: Slots | undefined): boolean {
  return (
    slots !== undefined && Object.values(slots).some((text) => text !== undefined && text !== '')
  );
}

const imagePagesShape = {
  pageSize: z.optional(z.union([pageSizeSchema, z.literal('image')])),
  orientation: z.optional(z.enum(['auto', 'portrait', 'landscape'])),
  margin: z.optional(marginsSchema),
  fit: z.optional(z.enum(['contain', 'cover', 'stretch'])),
};

const fontFilesSchema = z.strictObject({
  regular: inputRefSchema,
  bold: z.optional(inputRefSchema),
  italic: z.optional(inputRefSchema),
  boldItalic: z.optional(inputRefSchema),
  code: z.optional(inputRefSchema),
});

const textPagesShape = {
  source: inputRefSchema,
  pageSize: z.optional(pageSizeSchema),
  margin: z.optional(marginsSchema),
  fontSize: z.optional(z.number().check(z.gte(4), z.lte(72))),
  missingCharacters: z.optional(z.enum(['error', 'replace'])),
};

/** @internal */
export const coreSchemas: { readonly [K in keyof CoreArgsMap]: z.core.$ZodType<CoreArgsMap[K]> } = {
  fromImages: z.strictObject({
    images: z.array(inputRefSchema).check(z.minLength(1), z.maxLength(5000)),
    ...imagePagesShape,
  }),
  fromText: z.strictObject({ ...textPagesShape, font: z.optional(fontSchema) }),
  fromMarkdown: z.strictObject({
    ...textPagesShape,
    fonts: z.optional(fontFilesSchema),
    images: z.optional(z.record(z.string(), inputRefSchema)),
    bookmarks: z.optional(z.boolean()),
  }),
  fromSVG: z.strictObject({
    source: inputRefSchema,
    ...imagePagesShape,
    fonts: z.optional(fontFilesSchema),
    images: z.optional(z.record(z.string(), inputRefSchema)),
    missingCharacters: textPagesShape.missingCharacters,
  }),
  merge: z.strictObject({
    inputs: z.array(inputRefSchema).check(z.minLength(1)),
    at: z.optional(
      z.union([z.literal('start'), z.literal('end'), z.strictObject({ after: z.int() })]),
    ),
    bookmarks: z.optional(z.boolean()),
  }),
  split: z.union([
    z.strictObject({ ranges: z.array(pageSelectionSchema).check(z.minLength(1)), ...fileName }),
    z.strictObject({ every: z.int().check(z.minimum(1)), ...fileName }),
    z.strictObject({ maxBytes: z.int().check(z.minimum(1024)), ...fileName }),
    z.strictObject({
      byBookmarks: z.strictObject({
        level: z.optional(z.int().check(z.minimum(1), z.maximum(10))),
      }),
      ...fileName,
    }),
  ]),
  extractPages: z.strictObject({ pages: pageSelectionSchema }),
  removePages: z.strictObject({ pages: pageSelectionSchema }),
  removeBlankPages: z.strictObject({ pages: z.optional(pageSelectionSchema) }),
  reorder: z.strictObject({ order: z.array(pageNumberSchema).check(z.minLength(1)) }),
  rotate: z.strictObject({
    pages: z.optional(pageSelectionSchema),
    degrees: z.literal([90, 180, 270, -90, -180, -270]),
  }),
  duplicate: z.strictObject({
    pages: pageSelectionSchema,
    copies: z.optional(z.int().check(z.minimum(1), z.maximum(100))),
  }),
  insertBlank: z.strictObject({
    after: z.optional(z.int()),
    count: z.optional(z.int().check(z.minimum(1), z.maximum(1000))),
    size: z.optional(pageSizeSchema),
  }),
  nUp: z.strictObject({
    perSheet: z.literal([2, 4, 6, 9, 16]),
    sheetSize: z.optional(pageSizeSchema),
    direction: z.optional(z.enum(['ltr', 'rtl'])),
    margin: z.optional(marginSchema),
    gap: z.optional(marginSchema),
    border: z.optional(colorSchema),
  }),
  booklet: z.strictObject({
    sheetSize: z.optional(pageSizeSchema),
    binding: z.optional(z.enum(['left', 'right'])),
    margin: z.optional(marginSchema),
    gutter: z.optional(marginSchema),
  }),
  crop: z.union([
    z.strictObject({ pages: z.optional(pageSelectionSchema), area: rectSchema }),
    z.strictObject({ pages: z.optional(pageSelectionSchema), margins: marginsSchema }),
  ]),
  resize: z.strictObject({
    pages: z.optional(pageSelectionSchema),
    size: pageSizeSchema,
    scale: z.optional(z.enum(['fit', 'none'])),
  }),
  setMetadata: z.strictObject({
    title: nullableText,
    author: nullableText,
    subject: nullableText,
    keywords: z.optional(z.nullable(z.array(z.string()))),
    creator: nullableText,
    producer: nullableText,
    creationDate: z.optional(z.nullable(isoDate)),
    modificationDate: z.optional(z.nullable(isoDate)),
    language: z.optional(
      z.nullable(
        z.string().check(
          z.regex(/^[a-z]{2,3}(-[a-z0-9]{1,8})*$/i, {
            message: 'Expected the code of a language, such as "fr" or "en-GB"',
          }),
        ),
      ),
    ),
  }),
  addText: z.strictObject({
    text: textSchema,
    pages: z.optional(pageSelectionSchema),
    at: pointSchema,
    maxWidth: z.optional(lengthSchema),
    lineHeight: z.optional(z.number().check(z.positive(), z.lte(10))),
    align: z.optional(z.enum(['left', 'center', 'right'])),
    rotate: z.optional(angleSchema),
    ...textStyleShape,
  }),
  addImage: z.strictObject({
    image: inputRefSchema,
    pages: z.optional(pageSelectionSchema),
    at: z.strictObject({
      x: coordinateSchema,
      y: coordinateSchema,
      width: z.optional(lengthSchema),
      height: z.optional(lengthSchema),
    }),
    opacity: z.optional(opacitySchema),
  }),
  addShape: z.strictObject({
    shape: z.union([
      z.strictObject({ type: z.literal('rectangle'), ...rectShape }),
      z.strictObject({ type: z.literal('ellipse'), ...rectShape }),
      z.strictObject({ type: z.literal('line'), from: pointSchema, to: pointSchema }),
    ]),
    pages: z.optional(pageSelectionSchema),
    stroke: z.optional(colorSchema),
    strokeWidth: z.optional(z.number().check(z.gte(0), z.lte(1000))),
    fill: z.optional(colorSchema),
    opacity: z.optional(opacitySchema),
  }),
  watermark: z.union([
    z.strictObject({ text: textSchema, ...textStyleShape, ...watermarkShape }),
    z.strictObject({
      image: inputRefSchema,
      width: z.optional(lengthSchema),
      ...watermarkShape,
      opacity: z.optional(opacitySchema),
    }),
  ]),
  pageNumbers: z.strictObject({
    pages: z.optional(pageSelectionSchema),
    format: z.optional(textSchema),
    position: z.optional(anchorSchema),
    start: z.optional(z.int().check(z.gte(-1_000_000), z.lte(1_000_000))),
    margin: z.optional(marginSchema),
    ...textStyleShape,
  }),
  bates: z.strictObject({
    pages: z.optional(pageSelectionSchema),
    prefix: batesAffix,
    suffix: batesAffix,
    start: z.optional(z.int().check(z.gte(0), z.lte(999_999_999_999))),
    digits: z.optional(z.int().check(z.gte(1), z.lte(15))),
    position: z.optional(anchorSchema),
    margin: z.optional(marginSchema),
    ...textStyleShape,
  }),
  headerFooter: z
    .strictObject({
      pages: z.optional(pageSelectionSchema),
      header: z.optional(slotsSchema),
      footer: z.optional(slotsSchema),
      margin: z.optional(marginSchema),
      ...textStyleShape,
    })
    .check(
      z.refine((args) => hasText(args.header) || hasText(args.footer), {
        message: 'Give a header or a footer text',
      }),
    ),
  addLink: z.strictObject({
    page: pageNumberSchema,
    area: rectSchema,
    to: z.union([
      z.strictObject({ url: linkUrlSchema }),
      z.strictObject({ page: pageNumberSchema }),
    ]),
  }),
  setBookmarks: z.strictObject({ bookmarks: z.array(bookmarkSchema).check(z.maxLength(10_000)) }),
  setPageLabels: z.strictObject({
    ranges: z
      .array(
        z.strictObject({
          from: pageNumberSchema,
          style: z.optional(
            z.enum(['decimal', 'lowerRoman', 'upperRoman', 'lowerLetters', 'upperLetters', 'none']),
          ),
          prefix: z.optional(z.string().check(z.maxLength(100))),
          start: z.optional(z.int().check(z.gte(1), z.lte(999_999))),
        }),
      )
      .check(z.maxLength(10_000)),
  }),
  setLayers: z.strictObject({ show: z.optional(layerKeys), hide: z.optional(layerKeys) }).check(
    z.refine((args) => args.show !== undefined || args.hide !== undefined, {
      message: 'Give the layers to show or to hide',
    }),
  ),
  addAttachment: z.strictObject({
    file: inputRefSchema,
    name: z.string().check(z.minLength(1), z.maxLength(255)),
    description: z.optional(z.string().check(z.maxLength(1000))),
    mimeType: z.optional(z.string().check(z.regex(/^[\w.+-]+\/[\w.+-]+$/))),
  }),
  removeAttachments: z.strictObject({
    names: z.optional(z.array(z.string().check(z.minLength(1))).check(z.minLength(1))),
  }),
};

/** @internal */
export type CoreOp = keyof CoreArgsMap;
/** @internal */
export type CoreArgs<K extends CoreOp> = CoreArgsMap[K];
