import { loader } from 'fumadocs-core/source';
import { defineDocs } from 'fumadocs-mdx/macro';

/** The MDX pages of content/docs, compiled at build time. */
const docs = defineDocs({ dir: 'content/docs' });

export const source = loader({ baseUrl: '/docs', source: docs.toFumadocsSource() });
