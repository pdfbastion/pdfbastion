import type * as PdfBastion from 'pdfbastion';

export type Bastion = typeof PdfBastion;

let loading: Promise<Bastion> | undefined;

/** The library, loaded when the playground first runs a recipe (the page ships without it). */
export function bastion(): Promise<Bastion> {
  loading ??= import('pdfbastion').catch((error: unknown) => {
    // A failed download can be retried by the next run.
    loading = undefined;
    throw error;
  });
  return loading;
}
