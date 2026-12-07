# Changesets

Every PR that changes a published package (`pdfbastion`, `@pdfbastion/*`) adds a changeset: run `pnpm changeset`, pick the packages, the bump type and write a one-line summary for the changelog.

All published packages are in one `fixed` group: they always share the same version. Until the first release (`release/lib-0.1.0`), packages stay at `0.0.0` and changesets accumulate; the first `changeset version` sets every package to `0.1.0`.
