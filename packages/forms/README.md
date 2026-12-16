# @pdfbastion/forms

PDF Bastion plugin: create, fill and flatten PDF forms (AcroForm), add visual signatures. Everything runs
locally: no file leaves the device.

Part of [PDF Bastion](https://github.com/pdfbastion/pdfbastion). The API is stable:
[what a new version may change](https://docs.pdfbastion.com/docs/concepts/versions).

## Install

```bash
npm install @pdfbastion/core @pdfbastion/forms
```

Or install [`pdfbastion`](../pdfbastion), which includes every plugin and registers them.

```ts
import { pdf, use } from '@pdfbastion/core';
import { formsPlugin } from '@pdfbastion/forms';

use(formsPlugin); // the all-in-one `pdfbastion` package does it for you

const bytes = await pdf(file)
  .fillForm({ name: 'Ann Smith', agree: true, size: 'M', languages: ['fr', 'en'] })
  .signVisual({
    signature: { text: 'Ann Smith' }, // or { image: pngOrJpegBytes }
    pages: 'last',
    area: { x: 350, y: 700, width: 180, height: 50 },
    date: { locale: 'fr-FR' },
    initials: { text: 'AS' },
  })
  .flattenForm()
  .save();
```

The plugin's operations run on the calling thread, not in a worker, and load on first use.

## addFormFields

Adds fields to existing pages: `text`, `checkbox`, `radio`, `dropdown`, `listbox` and `signature`
(an empty field, to be signed in a PDF reader).

```ts
const form = await pdf(file)
  .addFormFields([
    { type: 'text', name: 'fullName', page: 1, area: { x: 72, y: 120, width: 220, height: 22 } },
    {
      type: 'dropdown',
      name: 'country',
      page: 1,
      area: { x: 72, y: 160, width: 220, height: 22 },
      options: ['France', 'Morocco'],
    },
  ])
  .save();
```

- Every field takes `required`, `readOnly` and `tooltip`.
- A name already in the form fails with `FORM_FIELD_EXISTS`. Dots make groups: `address.city`.
- Initial values follow the rules of `fillForm` below.

## fillForm

Values by field name:

| Field        | Value                                               |
| ------------ | --------------------------------------------------- |
| Text         | a string (`\n` for a new line in a multiline field) |
| Checkbox     | `true` or `false`                                   |
| Radio group  | the option to select                                |
| Dropdown     | an option                                           |
| List box     | a list of options, or one option                    |
| Any of these | `null` clears the field                             |

- A field name the form does not have fails with `FORM_FIELD_NOT_FOUND` (`details.fields` lists
  the form's fields), unless `{ ignoreUnknownFields: true }`.
- A value that does not suit the field (wrong type, unknown option, text over the field's
  maximum length) fails with `INVALID_ARGUMENT`, naming the field.
- The field appearances are redrawn, so every viewer shows the new values. They use Helvetica,
  which covers Windows-1252 only: another character fails with `INVALID_ARGUMENT`.
- `{ flatten: true }` flattens the form after filling.
- XFA forms (Adobe's XML Forms Architecture) cannot be filled: their XFA data is removed, with the
  `XFA_REMOVED` warning, and viewers show the AcroForm fields instead.

## flattenForm

Draws each field's appearance into the page and removes the fields: the values can no longer be
changed. Signature fields are removed too (`SIGNATURES_REMOVED` warning). A document without a
form is left as it is.

## signVisual

A visible signature: an image (JPEG, PNG or WebP, fitted in `area` and centered) or a typed name
(Times-Italic by default, sized to fill `area` unless `size` is given). It is **not** a digital
signature: nothing certifies who signed or that the file was not changed afterwards.

- `pages`: the pages to sign, such as `'last'`, `'all'` or `[1, 3]`.
- `date`: today's date under the area, as `Intl.DateTimeFormat` writes it (default locale
  `'en-US'`, style `'long'`).
- `initials`: text on every other page, at `position` (default `'bottom-right'`).

Coordinates are those of `@pdfbastion/core`: points from the top-left corner of the displayed page.

## Documentation

- [Create and fill forms](https://docs.pdfbastion.com/docs/guides/forms)
- [Sign visually](https://docs.pdfbastion.com/docs/guides/sign)
- [API reference](https://docs.pdfbastion.com/docs/api/forms)

## License

MIT. Dependency: [`@cantoo/pdf-lib`](https://github.com/cantoo-scribe/pdf-lib) (MIT).
