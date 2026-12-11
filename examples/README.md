# Examples

Integration examples for Node, Vite and Next.js. Each one is a standalone project, deliberately
**not** a pnpm workspace member: it installs the packages from `pnpm pack` tarballs, the same files
npm will receive, so it catches packaging mistakes (missing files, wrong `exports`, WASM assets,
bundler quirks) before anything is published.

| Example       | Shows                                                                                                  |
| ------------- | ------------------------------------------------------------------------------------------------------ |
| [node](node/) | ES module and CommonJS scripts (merge, rotate, sanitize, info, render, `fromImages`, split), the CLI   |
| [vite](vite/) | A vanilla TypeScript page: thumbnails rendered by PDFium in a Web Worker, merge, sanitize and download |
| [next](next/) | The same page as a Next.js App Router client component                                                 |

## Running them

From the repository root, after `pnpm install`:

```bash
pnpm build
pnpm examples:check
```

`examples:check` packs every published package into `examples/.tarballs/`, installs each example
from those tarballs and checks it:

- **node**: type-checks the scripts against the published declarations, runs the ES module and
  CommonJS scripts and the `pdfbastion` binary.
- **vite** and **next**: production build (Next.js with Turbopack, then webpack), then the
  production server and the dev server are opened in headless Chromium. The page opens two PDFs,
  renders thumbnails and downloads the merged, sanitized file. A page error, a console error, a run
  that could not start a worker (`WORKERS_UNAVAILABLE`) or any request leaving `localhost` fails
  the check. Install Chromium once with
  `pnpm exec playwright install chromium`.

Run one example with `pnpm examples:check vite`. To work on an example by hand, run
`pnpm examples:pack` then `pnpm install` and the example's scripts in its folder. Installs and
lockfiles stay local (git-ignored): the tarballs change with every build.

In your own project, replace the `file:../.tarballs/…` dependencies with the published versions
and drop `pnpm-workspace.yaml`.

## Size budgets

What a browser downloads from the Vite example's production build, gzip, checked by size-limit in
`pnpm examples:check` ([`vite/.size-limit.json`](vite/.size-limit.json)). Measured on
2026-12-09 with Vite 8.4.1.

| Part                                                                                                        | When it loads                                               | Size     | Budget |
| ----------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- | -------- | ------ |
| App entry (example code, pipeline, recipes, worker pool)                                                    | page load                                                   | 22.5 kB  | 30 kB  |
| Worker script                                                                                               | first run                                                   | 16.6 kB  | 25 kB  |
| pdf-lib engine chunk, two copies (worker; page thread for the inline fallback and the forms plugin)         | first page operation (one copy; both with forms operations) | 502.7 kB | 520 kB |
| Other chunks, two copies each: PDFium glue, operations, drawing, forms and annotate plugins, render, codecs | on demand                                                   | 167.6 kB | 180 kB |
| Text, `openDocument` and `compress` chunks                                                                  | first use                                                   | 10.3 kB  | 15 kB  |
| fontkit, two copies                                                                                         | first font file embedded                                    | 309.3 kB | 330 kB |
| PDFium WASM                                                                                                 | first render                                                | 2.15 MB  | 2.2 MB |
| Image codec WASM: PNG, JPEG, WebP encoder and decoder                                                       | first use of each format                                    | 386.3 kB | 420 kB |

The library's own budgets, without dependencies, are in the root `.size-limit.json` (`pnpm size`).
