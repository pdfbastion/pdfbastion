# PDF Bastion with Next.js

The Vite example's page as an App Router client component
([`app/pdf-tool.tsx`](app/pdf-tool.tsx)). `pdfbastion` runs in the browser, in a Web Worker, plugin
operations (`sanitize()` here) included; the server only sends the page. No Next.js configuration is needed for PDF Bastion, with
Turbopack (`next build`, `next dev`) or webpack (`next build --webpack`).

```bash
pnpm install
pnpm dev       # or: pnpm build && pnpm start
```
