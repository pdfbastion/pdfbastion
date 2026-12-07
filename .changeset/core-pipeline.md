---
'@pdfbastion/core': minor
---

Add the runtime: `pdf()` pipelines with `save`, `saveAll` and `info`, `runRecipe`, `configure`
and `use`. Page operations run on pdf-lib, loaded on first use: `merge` (with form fields and
bookmarks), `split` (ranges, every N pages, maximum size, bookmarks), `extract`, `removePages`,
`reorder`, `rotate`, `duplicate`, `insertBlank` and `setMetadata`. `RecipeInput` gains an
optional `password`, and the plugin authoring types (`@beta`) now describe engines and
operation implementations.
