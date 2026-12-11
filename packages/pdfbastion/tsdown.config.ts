import { packageConfig } from '../../tooling/tsdown.base.ts';

// `worker` is the pool's worker script, with the official plugins, loaded by URL next to the entry.
export default packageConfig({ entry: ['src/index.ts', 'src/worker.ts'] });
