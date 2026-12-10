/**
 * PDF Bastion plugin: password protection and sanitization of PDFs. Register it with
 * `use(securePlugin)`; the all-in-one `pdfbastion` package does it for you.
 *
 * @packageDocumentation
 */
import type { PdfBastionPlugin } from '@pdfbastion/core';
import { argsParser, secureSchemas } from '@pdfbastion/core/internal';

import packageJson from '../package.json' with { type: 'json' };

/**
 * Implements `protect` and `sanitize` on the pdf-lib engine, and `unlock` on whichever engine
 * holds the document (ADR 0002). Implementations load on first use.
 *
 * - `protect`: AES-256 (default) or AES-128, user and owner passwords, permissions.
 * - `unlock`: removes the encryption of an input opened with one of its passwords. Both engines
 *   save decrypted, so the step only records the choice; the executor refuses to save an
 *   encrypted input without `unlock()` or `protect()`, and to unlock without a password.
 * - `sanitize`: removes metadata, JavaScript, embedded files, hidden layers (their content
 *   included), form actions, thumbnails and private application data; links on request.
 *
 * @public
 */
export const securePlugin: PdfBastionPlugin = {
  name: packageJson.name,
  version: packageJson.version,
  operations: [
    {
      op: 'protect',
      engine: 'pdf-lib',
      parse: argsParser<unknown>('protect', secureSchemas.protect),
      load: async () => (await import('./protect.ts')).protect,
    },
    {
      op: 'unlock',
      engine: 'pdf-lib',
      parse: argsParser<unknown>('unlock', secureSchemas.unlock),
      load: () => Promise.resolve({ run: () => Promise.resolve() }),
    },
    {
      op: 'sanitize',
      engine: 'pdf-lib',
      parse: argsParser<unknown>('sanitize', secureSchemas.sanitize),
      load: async () => (await import('./sanitize.ts')).sanitize,
    },
  ],
};
