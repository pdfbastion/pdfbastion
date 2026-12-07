# PDF Bastion with Vite

A vanilla TypeScript page: choose PDF files, see the first file's pages rendered by PDFium, merge
them and download the result. Everything runs in a Web Worker; no file is uploaded.

```bash
pnpm install
pnpm dev       # or: pnpm build && pnpm preview
pnpm size      # size budgets of the production build
```

[`vite.config.ts`](vite.config.ts) holds the settings PDF Bastion needs with Vite: WASM
packages kept out of dependency pre-bundling, pdf-lib and fontkit pre-bundled for the worker, and ES module
workers.
