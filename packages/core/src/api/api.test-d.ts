/**
 * Type-level tests of the public API (ADR 0001): they show the intended usage and are checked by
 * `pnpm typecheck`. Runtime functions don't exist yet (step 4), so they are declared here.
 */
import { expectTypeOf } from 'vitest';

import type {
  FromImagesFunction,
  OpenDocumentFunction,
  OutputFile,
  PdfFunction,
  PdfPipeline,
  Recipe,
  RecipeV1,
  RecipeResult,
  RenderedPage,
  RunRecipeFunction,
  TextRun,
} from '../index.ts';

declare const pdf: PdfFunction;
declare const fromImages: FromImagesFunction;
declare const openDocument: OpenDocumentFunction;
declare const runRecipe: RunRecipeFunction;
declare const fileA: File;
declare const fileB: Uint8Array;
declare const signaturePng: Blob;
declare const controller: AbortController;

export async function pipelineUsage(): Promise<void> {
  // spec §5.1, with the ADR's coordinate and naming decisions
  const bytes = await pdf(fileA, { id: 'contract' })
    .merge([fileB, { input: '/tmp/annex.pdf', id: 'annex', password: 'secret' }])
    .removePages([3])
    .rotate({ pages: [1], degrees: 90 })
    .fillForm({ fullName: 'Ibrahim', agree: true })
    .signVisual({
      signature: { image: signaturePng },
      pages: 'last',
      area: { x: 400, y: 700, width: 160, height: 60 },
    })
    .redact({ detect: ['email', 'iban', 'phone', 'fr-nir'] })
    .sanitize()
    .compress({ level: 'balanced' })
    .protect({ userPassword: 'secret', permissions: { print: true, copy: false } })
    .save({ onProgress: (p) => p.percent, signal: controller.signal });
  expectTypeOf(bytes).toEqualTypeOf<Uint8Array<ArrayBuffer>>();

  // immutable pipelines can be branched
  const base = pdf(fileA).removePages('1-2, last');
  expectTypeOf(base.rotate({ degrees: 180 })).toEqualTypeOf<PdfPipeline>();

  // split returns several files, and only saveAll() is offered
  const parts = await pdf(fileA).split({ every: 2, fileName: 'part-{index}' }).saveAll();
  expectTypeOf(parts).toEqualTypeOf<OutputFile[]>();
  // @ts-expect-error a split pipeline cannot be saved as one PDF
  await pdf(fileA).split({ every: 2 }).save();

  expectTypeOf(await pdf(fileA).toText()).toEqualTypeOf<string>();
  expectTypeOf(await pdf(fileA).toText({ withPositions: true })).toEqualTypeOf<TextRun[]>();
  expectTypeOf(await fromImages([signaturePng], { pageSize: 'A4' }).toImages()).toEqualTypeOf<
    RenderedPage[]
  >();

  // a pipeline is not thenable: `await pdf(x)` resolves to the pipeline itself (and the
  // `@typescript-eslint/await-thenable` lint rule reports it); a terminal method is required
  expectTypeOf<Awaited<PdfPipeline>>().toEqualTypeOf<PdfPipeline>();

  // @ts-expect-error rotations are multiples of 90 degrees
  pdf(fileA).rotate({ degrees: 45 });
}

export async function recipeUsage(): Promise<void> {
  const recipe: Recipe = pdf(fileA).merge([fileB]).protect({ userPassword: 'x' }).toRecipe();
  const result = await runRecipe(recipe, {
    inputs: { 'input-1': fileA, 'input-2': fileB },
    secrets: { userPassword: 'x' },
  });
  if (result.kind === 'pdf') expectTypeOf(result.bytes).toEqualTypeOf<Uint8Array<ArrayBuffer>>();
  expectTypeOf(result).toEqualTypeOf<RecipeResult>();
}

export async function oldRecipeUsage(): Promise<void> {
  const old: RecipeV1 = {
    version: 1,
    inputs: [{ id: 'main', kind: 'pdf' }],
    steps: [{ op: 'extract', args: { pages: [1] } }],
    output: { kind: 'pdf' },
  };
  expectTypeOf(await runRecipe(old, { inputs: { main: fileA } })).toEqualTypeOf<RecipeResult>();
}

export async function documentUsage(): Promise<void> {
  await using doc = await openDocument(fileA, { password: 'secret' });
  const page = await doc.getPage(1);
  expectTypeOf((await page.render({ dpi: 144 })).bytes).toEqualTypeOf<Uint8Array<ArrayBuffer>>();
  expectTypeOf(await doc.search('invoice')).items.toHaveProperty('areas');
}
