import { packageConfig } from '../../tooling/tsdown.base.ts';

// Node only. `bin` is the `pdfbastion` executable (ESM, keeps its #! line).
export default packageConfig({
  entry: ['src/index.ts', 'src/bin.ts'],
  platform: 'node',
  target: 'node20',
  // Same file names as the other packages (.js / .cjs), which package.json points to.
  fixedExtension: false,
});
