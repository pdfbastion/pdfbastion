---
'@pdfbastion/core': patch
---

Output bytes are typed `Uint8Array<ArrayBuffer>` (`save()`, `saveAll()` files, `toImages()` pages,
`runRecipe` PDF results), so they can be passed to `new Blob()`, `Response` or `crypto.subtle`
without a cast under TypeScript 5.7 and later. Inputs still accept any `Uint8Array`.

Vite no longer warns about `new URL("../worker.ts", import.meta.url)` when bundling the package:
the worker path used by Node `worker_threads` is no longer a literal that bundlers try to resolve.
The README documents the Vite settings the dev server needs and notes that Next.js needs none.
