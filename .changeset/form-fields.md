---
'pdfbastion': minor
'@pdfbastion/core': minor
'@pdfbastion/forms': minor
---

Add `addFormField`: create text fields, checkboxes, radio groups, dropdowns, list boxes and empty
signature fields, upright on rotated pages. A name already in the form fails with the new
`FIELD_EXISTS` error code.

`fillForm` now keeps the automatic font size of a field: filling it again with a longer text, here
or in a PDF reader, fits the new text.
