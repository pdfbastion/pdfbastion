/**
 * PDF Bastion, all-in-one entry: re-exports `@pdfbastion/core` and the forms, annotate, secure
 * and optimize plugins, and registers the plugins, so every operation works without `use()`.
 *
 * @packageDocumentation
 */
import { annotatePlugin } from '@pdfbastion/annotate';
import { use } from '@pdfbastion/core';
import { formsPlugin } from '@pdfbastion/forms';
import { optimizePlugin } from '@pdfbastion/optimize';
import { securePlugin } from '@pdfbastion/secure';

export * from '@pdfbastion/core';
export * from '@pdfbastion/forms';
export * from '@pdfbastion/annotate';
export * from '@pdfbastion/secure';
export * from '@pdfbastion/optimize';

use(formsPlugin, annotatePlugin, securePlugin, optimizePlugin);
