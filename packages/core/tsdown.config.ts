import { realpathSync } from 'node:fs';
import { dirname } from 'node:path';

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

/**
 * Written into the file that `fromMarkdown()` loads, rather than installed next to the package:
 * applications get one file, and nothing more to set in their bundler.
 */
const BUNDLED: Readonly<Record<string, string>> = {
  'markdown-it': 'LICENSE',
  entities: 'LICENSE',
  'linkify-it': 'LICENSE',
  mdurl: 'LICENSE',
  'punycode.js': 'LICENSE-MIT.txt',
  'uc.micro': 'LICENSE.txt',
};
/** Where pnpm puts `markdown-it` and what it needs, side by side. */
const BUNDLED_FROM = dirname(realpathSync('node_modules/markdown-it'));

// `worker` is the pool's worker script, loaded by URL next to the entry chunk. The `internal`
// entries are for the official plugins only (`@pdfbastion/core/internal…`).
export default packageConfig({
  deps: {
    alwaysBundle: Object.keys(BUNDLED).map(
      (name) => new RegExp(`^${name.replace('.', '\\.')}(?:/|$)`),
    ),
  },
  // `punycode.js` only says where its files are in these old fields.
  inputOptions: { resolve: { mainFields: ['module', 'main'] } },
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
    ...Object.entries(BUNDLED).map(([name, license]) => ({
      from: `${BUNDLED_FROM}/${name}/${license}`,
      to: 'dist/licenses',
      rename: `${name}.LICENSE`,
    })),
    { from: 'wasm-assets.md', to: 'dist/wasm', rename: 'README.md' },
    ...Object.entries(WASM_LICENSES).map(([name, from]) => ({
      from,
      to: 'dist/wasm/licenses',
      rename: name,
    })),
  ],
});
