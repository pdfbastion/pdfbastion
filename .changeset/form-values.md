---
'pdfbastion': major
'@pdfbastion/core': major
'@pdfbastion/forms': major
---

**Breaking:** `formFields()` and `formValues()` give values whose shape depends on the type of the field only. A dropdown where nothing is chosen reads `null`, as radio buttons do, and is left out of `formValues()`: it used to read `[]`. A list box always reads a list: with a single choice, it used to read a string.

`fillForm()` takes `null` to clear a field of any type. Radio buttons could not be cleared before.
