---
'@pdfbastion/core': minor
'pdfbastion': minor
---

`formFields()` says more about each field, enough to show the form over the page:

- `widgets`: every place the field is shown, with its `page`, its `area` and, for radio buttons, the `option` it selects.
- `multiline` and `maxLength` for text fields.

`page` and `area` do not change: they are those of the first widget.
