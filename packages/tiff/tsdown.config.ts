import { packageConfig } from '../../tooling/tsdown.base.ts';

// `worker` reads files in parallel; it is loaded by URL next to the entry.
export default packageConfig({ entry: ['src/index.ts', 'src/worker.ts'] });
