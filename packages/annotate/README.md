# @pdfbastion/annotate

PDF Bastion plugin: add, remove and flatten PDF annotations, and exchange them with other applications (XFDF). Everything runs locally: no file
leaves the device.

Part of [PDF Bastion](https://github.com/pdfbastion/pdfbastion). The API is stable:
[what a new version may change](https://docs.pdfbastion.com/docs/concepts/versions).

## Install

```bash
npm install @pdfbastion/core @pdfbastion/annotate
```

Or install [`pdfbastion`](../pdfbastion), which includes every plugin and registers them.

```ts
import { pdf, use } from '@pdfbastion/core';
import { annotatePlugin } from '@pdfbastion/annotate';

use(annotatePlugin); // the all-in-one `pdfbastion` package does it for you

const bytes = await pdf(file)
  .addAnnotations([
    {
      type: 'highlight',
      page: 1,
      areas: [{ x: 72, y: 100, width: 200, height: 14 }],
      note: 'Check this',
    },
    { type: 'note', page: 1, at: { x: 520, y: 72 }, text: 'Signed copy received' },
    { type: 'freeText', page: 2, area: { x: 72, y: 72, width: 300, height: 60 }, text: 'Draft' },
    {
      type: 'ink',
      page: 2,
      paths: [
        [
          { x: 80, y: 200 },
          { x: 140, y: 230 },
          { x: 200, y: 200 },
        ],
      ],
    },
    {
      type: 'stamp',
      page: 3,
      area: { x: 400, y: 700, width: 120, height: 60 },
      image: approvedPng,
    },
  ])
  .save();

const clean = await pdf(file)
  .removeAnnotations({ types: ['note'], pages: '1-3' })
  .save();
const flat = await pdf(bytes).flattenAnnotations().save();
```

The plugin's operations run on the calling thread, not in a worker, and load on first use.

## addAnnotations

| Type                                  | Content                                                                  | Default                                   |
| ------------------------------------- | ------------------------------------------------------------------------ | ----------------------------------------- |
| `highlight`, `underline`, `strikeout` | `areas` (one rectangle per line of text), `color`, `note` (comment text) | yellow highlight, red underline/strikeout |
| `note`                                | `at` (top-left of a 20 × 20 icon), `text` shown when opened              |                                           |
| `freeText`                            | `area`, `text` wrapped to the area's width, text style (`font`, `size`…) | Helvetica 12, black                       |
| `ink`                                 | `paths`: lists of points, `color`, `width`                               | black, 2 points                           |
| `stamp`                               | `area`, `image` (JPEG, PNG or WebP), fitted in the area and centered     |                                           |

- Coordinates are those of `@pdfbastion/core`: points from the top-left corner of the page as
  displayed (crop box and rotation applied).
- The library draws each annotation's appearance itself, so every viewer shows it the same way.
- Comment texts take any script. `freeText` follows the font rules of `addText`: the standard
  fonts cover Windows-1252 only; pass `font: { file }` for other scripts.

## removeAnnotations

Removes every annotation, or those matching all the given criteria: `pages`, `types` (`note`,
`highlight`, `link`, `square`…: the PDF subtype with a lowercase first letter, `/Text` being
`note`) and `ids` (`<object number>-<generation>`, as `doc.annotations()` gives them).

- Form fields are never removed: `types: ['widget']` fails with `INVALID_ARGUMENT`. Use
  `flattenForm` from `@pdfbastion/forms`.
- An annotation's popup is removed with it.
- Ids that match nothing give the `ANNOTATION_NOT_FOUND` warning.

## flattenAnnotations

Draws each annotation's appearance into its page, then removes the annotation, on all pages or
`pages`.

- Form fields, links and popups are left as they are.
- Hidden annotations are removed without being drawn.
- An annotation without an appearance cannot be drawn: it is kept, with the
  `ANNOTATION_NOT_FLATTENED` warning.

## exportXfdf and importXfdf

```ts
import { exportXfdf } from '@pdfbastion/annotate';

const xfdf = await exportXfdf(reviewed); // a string; needs no use()
const merged = await pdf(original).importXfdf({ xfdf }).save();
```

XFDF is the XML format PDF applications exchange comments in.

- Exchanged: `highlight`, `underline`, `strikeout`, `squiggly`, `note`, `freeText`, `ink`, `square`,
  `circle`, `line`, `polygon` and `polyLine`, with author, dates, text, colors, opacity and answers.
  Others are left out, with the `ANNOTATION_NOT_EXCHANGED` warning.
- `exportXfdf` takes `pages` and `types`.
- An imported annotation replaces the one of the same name; `replace: false` keeps both.
- The library draws each annotation. Free text uses the standard fonts (Windows-1252): in other scripts it
  is added without a drawing, with the `ANNOTATION_NOT_DRAWN` warning.
- Form values in the file are not used (`FORM_VALUES_IGNORED`): use `fillForm`.
- XML with a document type declaration is refused: no entity is expanded or fetched.

## Documentation

- [Comment and highlight](https://docs.pdfbastion.com/docs/guides/annotations)
- [Exchange annotations](https://docs.pdfbastion.com/docs/guides/xfdf)
- [API reference](https://docs.pdfbastion.com/docs/api/annotate)

## License

MIT. Dependency: [`@cantoo/pdf-lib`](https://github.com/cantoo-scribe/pdf-lib) (MIT).
