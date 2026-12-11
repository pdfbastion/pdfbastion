import { packageConfig } from '../../tooling/tsdown.base.ts';

/**
 * WASM files the package loads, copied to `dist/wasm/` so applications can self-host them
 * (`configure({ wasm: { baseUrl } })`). Names match the `WasmAsset` given to `wasm.resolve`.
 */
const WASM_ASSETS = [
  'node_modules/@embedpdf/pdfium/dist/pdfium.wasm',
  'node_modules/@jsquash/png/codec/pkg/squoosh_png_bg.wasm',
  'node_modules/@jsquash/jpeg/codec/enc/mozjpeg_enc.wasm',
  'node_modules/@jsquash/jpeg/codec/dec/mozjpeg_dec.wasm',
  'node_modules/@jsquash/webp/codec/enc/webp_enc_simd.wasm',
  'node_modules/@jsquash/webp/codec/enc/webp_enc.wasm',
  'node_modules/@jsquash/webp/codec/dec/webp_dec.wasm',
];

/** License texts shipped with the WASM files (they are redistributed in this package). */
const WASM_LICENSES: Readonly<Record<string, string>> = {
  'embedpdf-pdfium.LICENSE': 'node_modules/@embedpdf/pdfium/LICENSE',
  'pdfium.LICENSE': 'node_modules/@embedpdf/pdfium/LICENSE.pdfium',
  'jsquash.LICENSE': 'node_modules/@jsquash/png/LICENSE',
  'png-codec.LICENSE.md': 'node_modules/@jsquash/png/codec/LICENSE.codec.md',
  'mozjpeg-codec.LICENSE.md': 'node_modules/@jsquash/jpeg/codec/LICENSE.codec.md',
  'webp-codec.LICENSE.md': 'node_modules/@jsquash/webp/codec/LICENSE.codec.md',
};

// `worker` is the pool's worker script, loaded by URL next to the entry chunk. The `internal`
// entries are for the official plugins only (`@pdfbastion/core/internal…`).
export default packageConfig({
  entry: [
    'src/index.ts',
    'src/worker.ts',
    'src/internal.ts',
    'src/internal-pdf-lib.ts',
    'src/internal-pdfium.ts',
    'src/internal-worker.ts',
  ],
  copy: [
    { from: WASM_ASSETS, to: 'dist/wasm', flatten: true },
    { from: 'wasm-assets.md', to: 'dist/wasm', rename: 'README.md' },
    ...Object.entries(WASM_LICENSES).map(([name, from]) => ({
      from,
      to: 'dist/wasm/licenses',
      rename: name,
    })),
  ],
});
