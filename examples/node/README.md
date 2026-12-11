# PDF Bastion with Node

- `index.js` (ES module): merges two PDFs, rotates a page, sets the title, reads the document
  information, renders page 1 to PNG and turns that image back into a PDF.
- `index.cjs` (CommonJS, `require`): splits a PDF into one file per page.
- `pnpm cli`: the `pdfbastion` binary from `@pdfbastion/cli`.

```bash
pnpm install
pnpm start -- first.pdf second.pdf   # default: two files from ../../test-corpus
pnpm start:cjs -- file.pdf
pnpm cli
```

Results go to `out/`. Nothing to configure: in Node, the WASM files are read from the installed
packages and the work runs in `worker_threads`.
