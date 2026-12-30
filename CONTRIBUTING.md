# Contributing

Thank you for helping. Everyone taking part follows our
[code of conduct](CODE_OF_CONDUCT.md). This page explains how to set up the repository, how changes flow, and the
checklists for the two most common contributions: a new operation and a new test file.

## Set up

Follow [Working on this repository](README.md#working-on-this-repository) in the README: Node 26,
`corepack enable`, `pnpm install`, the headless browsers, the OCR language files, `pnpm build`,
`pnpm test`. Read
[ARCHITECTURE.md](ARCHITECTURE.md) before changing the library.

Git hooks are installed by `pnpm install`: `pre-commit` formats and lints the staged files
(lint-staged), `commit-msg` checks the message (commitlint).

## Branches

The repository follows Git Flow. `develop` is the default branch, where every change lands first;
`main` only receives releases.

| Branch                                   | From      | Into                           | For                                     |
| ---------------------------------------- | --------- | ------------------------------ | --------------------------------------- |
| `feature/<issue>-<slug>`                 | `develop` | `develop`                      | One issue, one branch, one pull request |
| `fix/…`, `chore/…`, `docs/…`             | `develop` | `develop`                      | Fixes, tooling, documentation           |
| `release/<x.y.z>`, `release/lib-<x.y.z>` | `develop` | `main`, then back to `develop` | Versioning and changelogs               |
| `hotfix/<x.y.z>`                         | `main`    | `main`, then back to `develop` | Urgent fixes to a release               |

```bash
git checkout develop && git pull
git checkout -b feature/42-n-up
# work, then:
pnpm changeset                     # if a published package changed
git commit -m "feat(core): add nUp"
git fetch origin && git rebase origin/develop
git push -u origin feature/42-n-up
```

Open the pull request into `develop` and fill in its template. Feature pull requests are squash
merged, so the **pull request title** becomes the commit on `develop`: it must follow the same
rules as a commit message. Releases and back-merges use merge commits.

Maintainers may merge their own branches into `develop` without a pull request, with a merge commit,
once CI is green on the branch: it runs on every push to `feature/`, `fix/`, `chore/` and `docs/`
branches. `main` always takes a pull request.

## Commit messages

[Conventional Commits](https://www.conventionalcommits.org), with a lowercase subject and one of
these scopes: `core`, `forms`, `annotate`, `secure`, `optimize`, `compare`, `ocr`, `heic`, `tiff`, `cli`, `web`,
`docs`, `i18n`, `seo`, `ci`, `deps`, `corpus`, `release`, `repo`.

```text
feat(secure): detect SIRET numbers
fix(core): keep bookmarks when pages are reordered
feat(core)!: rename insertBlank's position argument

BREAKING CHANGE: insertBlank({ position }) is now insertBlank({ after }).
```

## Changesets

Every pull request that changes a published package (`packages/*`, except `test-utils`) needs a
changeset: run `pnpm changeset`, pick the packages and the kind of change, and write one sentence
for the changelog. CI fails without it. Changes to the docs site, tests or tooling need none.

All published packages share one version, and follow
[semantic versioning](https://docs.pdfbastion.com/docs/concepts/versions): a breaking change is a
`major` bump, a new feature a `minor` and a fix a `patch`. A breaking change is rare, and is agreed in
an issue first. When something can be deprecated instead, deprecate it.

## Before you open a pull request

- `pnpm format`, `pnpm lint`, `pnpm typecheck` and `pnpm test` pass. CI also runs the size budgets,
  the package checks (`pnpm packages:check`: publint and Are the Types Wrong?), the examples and
  the docs end-to-end tests.
- New exports have TSDoc. Changes to the public API (exports, recipe operations, CLI flags) are
  listed in the pull request, with a migration note when they break something. A change to the
  shape of the API needs an [ADR](docs/adr/README.md) first.
- **No network.** Code in `packages/*` never uses `fetch`, `XMLHttpRequest`, `WebSocket`,
  `EventSource`, `navigator.sendBeacon`, remote imports or Node networking modules. The
  `pdfbastion/no-network` lint rule and `tooling/tests/no-network.test.ts` enforce it.
- **Licenses.** A new dependency must have a permissive license (MIT, Apache-2.0, BSD, ISC…): no
  GPL or AGPL. Add it to [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md) if it ships in a
  package.
- Docs and examples are updated in the same pull request.

## Releases

Packages are published to npm only by the `Release` workflow, when a release branch is merged into
`main`: never from a laptop.

1. From an up-to-date `develop`, create `release/lib-<version>` (a library-only release, named after
   the `pdfbastion` version).
2. Run `pnpm changeset version`: it sets the new version on every published package, writes their
   `CHANGELOG.md` and removes the changesets. Commit as `chore(release): lib <version>`.
3. Open a pull request into `main` and merge it with a merge commit once CI is green.
4. The workflow builds, runs `pnpm packages:check`, publishes with `pnpm changeset publish` (with
   npm provenance), pushes the `<package>@<version>` tags and opens one GitHub Release per
   package.
5. Back-merge `main` into `develop` with a pull request (merge commit).

The docs site, docs.pdfbastion.com, is deployed by the `Deploy docs` workflow on every push to
`main` (and by hand from the Actions tab): a production build of `apps/docs`, uploaded to the
Cloudflare Pages project `pdfbastion-docs`. To publish docs changes without a library release,
merge `develop` into `main` through `release/docs-<yyyy-mm-dd>` (no `changeset version`: pending
changesets stay pending and nothing is published to npm), then back-merge as above.

## Adding an operation

Take a new `nUp` operation in `@pdfbastion/core` as the example; a plugin operation follows the same path in its
own package.

1. **Name and arguments.** Declare the arguments in `OperationArgs`
   (`packages/core/src/api/operations.ts`) and the fluent method in `api/pipeline.ts` and
   `pipeline.ts`. The method name is the recipe `op` name. Coordinates are points from the top-left
   of the displayed page; pages are 1-based.
2. **Schema.** Add the zod schema to `packages/core/src/operations/core-schemas.ts` (or
   `<package>-schemas.ts`). Arguments that hold passwords go in `SECRET_FIELDS`
   (`recipe/compile.ts`), so they never end up in a recipe.
3. **Engine.** Check that the engine can do it. If it is a new capability, prove it first with a
   spike test in `spikes/engines` and record it in [docs/engines.md](docs/engines.md).
4. **Implementation.** Write the `OperationDefinition` (engine, parser, lazy `load`) and register
   it with the plugin. For a plugin operation, add it to `PACKAGE_HINTS` in
   `runtime/registry.ts`, so a missing plugin gives a helpful error.
5. **Tests.** Unit tests next to the code, a corpus test on the files of `test-corpus/`, and a
   `*.browser.test.ts` if the browser behaves differently.
6. **Documentation.** TSDoc on the method, the package README, a page or a section on the docs site
   (`apps/docs/content/docs`) with an example that compiles (`pnpm docs:samples`).
7. **CLI.** A command or a flag in `packages/cli`, when it makes sense on the command line.
8. **Changeset.** `pnpm changeset`.

## Adding a test file

The files in `test-corpus/` are generated by our own code (`packages/test-utils/src/corpus.ts`),
so we can redistribute them under the MIT license.

1. Prefer generating the file: add a function to `corpus.ts`, then run `pnpm corpus:generate`,
   which also rewrites `test-corpus/README.md`.
2. A file from elsewhere is accepted only if we may redistribute it. Note its source and license in
   `test-corpus/README.md`.
3. Keep every file under 500 KB, and never add a document with real personal data.

## Reporting bugs and asking for features

Use the issue templates. For a bug, attach a PDF that shows it (one without personal data) or the
recipe (`pipeline.toRecipe()`) that fails. Report security problems privately, as
[SECURITY.md](SECURITY.md) explains.

## License

By contributing to `packages/*`, you agree that your contribution is released under the
[MIT license](LICENSE).
