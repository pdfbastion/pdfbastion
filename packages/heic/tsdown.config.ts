import { packageConfig } from '../../tooling/tsdown.base.ts';

// `worker` converts photos in parallel; it is loaded by URL next to the entry. `libheif-js` (LGPL)
// is never bundled: it stays a package of its own, that anyone can replace.
export default packageConfig({
  entry: ['src/index.ts', 'src/worker.ts'],
  deps: { neverBundle: [/^libheif-js/] },
});
