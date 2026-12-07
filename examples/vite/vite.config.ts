import { defineConfig } from 'vite';

export default defineConfig({
  optimizeDeps: {
    // The engines load their WASM file with `new URL('x.wasm', import.meta.url)`. Pre-bundling
    // would move their code away from that file, so these packages are served as they are.
    exclude: ['@embedpdf/pdfium', '@jsquash/png', '@jsquash/jpeg', '@jsquash/webp'],
    // pdf-lib and fontkit are only imported by the worker, which the dev server does not scan.
    // They have CommonJS dependencies, so they must be pre-bundled explicitly. With
    // `@pdfbastion/core` installed directly, the entries start with '@pdfbastion/core > '.
    include: [
      'pdfbastion > @pdfbastion/core > @cantoo/pdf-lib',
      'pdfbastion > @pdfbastion/core > @cantoo/fontkit',
    ],
  },
  // The PDF Bastion worker is an ES module that loads its engines on demand.
  worker: { format: 'es' },
});
