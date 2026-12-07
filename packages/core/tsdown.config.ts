import { packageConfig } from '../../tooling/tsdown.base.ts';

// `worker` is the pool's worker script, loaded by URL next to the entry chunk.
export default packageConfig({ entry: ['src/index.ts', 'src/worker.ts'] });
