/**
 * Plugins (spec §8.1): `@pdfbastion/forms`, `annotate`, `secure`, `optimize` register the
 * operations they implement. The all-in-one `pdfbastion` package registers all of them.
 *
 * The plugin *authoring* contract (how an operation runs on an engine) is defined with the
 * engine adapters in step 4 and stays `@beta` until then.
 */
import type { OpName } from './operations.ts';

/** Engines an operation can run on (spec §6). @public */
export type EngineId = 'pdfium' | 'pdf-lib' | 'qpdf' | 'image' | 'js';

/** @beta */
export interface PdfBastionPlugin {
  /** npm package name, e.g. `@pdfbastion/secure`. */
  readonly name: string;
  readonly version: string;
  /** Operations implemented by this plugin. */
  readonly operations: readonly OpName[];
}

/** `use(...plugins)`: register plugins. Registering the same plugin twice is a no-op. @public */
export type UseFunction = (...plugins: readonly PdfBastionPlugin[]) => void;
