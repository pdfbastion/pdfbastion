import { defineConfig } from 'vite';

export default defineConfig({
  optimizeDeps: {
    // The engines load their WASM file with `new URL('x.wasm', import.meta.url)`. Pre-bundling
    // would move their code away from that file, so these packages are served as they are.
    exclude: ['@embedpdf/pdfium', '@jsquash/png', '@jsquash/jpeg', '@jsquash/webp'],
    // pdf-lib is only imported by the worker, which the dev server does not scan. It has a
    // CommonJS dependency, so it must be pre-bundled explicitly. With `@pdfbastion/core`
    // installed directly, the entry is '@pdfbastion/core > @cantoo/pdf-lib'.
    include: ['pdfbastion > @pdfbastion/core > @cantoo/pdf-lib'],
  },
  // The PDF Bastion worker is an ES module that loads its engines on demand.
  worker: { format: 'es' },
});
