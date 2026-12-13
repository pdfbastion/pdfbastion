import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

import { packageConfig } from '../../tooling/tsdown.base.ts';

// `tesseract-wasm` does not export its WASM files: `require.resolve` and bundlers cannot reach
// them, so they are copied next to the entry.
const engine = dirname(createRequire(import.meta.url).resolve('tesseract-wasm'));

/** License texts shipped with the WASM files (they are redistributed in this package). */
const WASM_LICENSES: Readonly<Record<string, string>> = {
  'tesseract-wasm.LICENSE.md': 'node_modules/tesseract-wasm/LICENSE.md',
  'tesseract.LICENSE': 'licenses/tesseract.LICENSE',
  'leptonica.LICENSE': 'licenses/leptonica.LICENSE',
};

// `worker` reads pages in parallel; it is loaded by URL next to the entry.
export default packageConfig({
  entry: ['src/index.ts', 'src/worker.ts'],
  copy: [
    ...['tesseract-core.wasm', 'tesseract-core-fallback.wasm'].map((file) => ({
      from: join(engine, file),
      to: 'dist/wasm',
    })),
    { from: 'wasm-assets.md', to: 'dist/wasm', rename: 'README.md' },
    ...Object.entries(WASM_LICENSES).map(([name, from]) => ({
      from,
      to: 'dist/wasm/licenses',
      rename: name,
    })),
  ],
});
