import { readFile } from 'node:fs/promises';

import { runRecipe } from 'pdfbastion';
import { describe, expect, it } from 'vitest';

import {
  EXAMPLES,
  formatRecipe,
  parseRecipe,
  recipeFromHash,
  recipeHash,
  resultFiles,
  secretNames,
} from './playground.ts';

const corpus = (name: string) =>
  readFile(new URL(`../../../test-corpus/${name}`, import.meta.url)).then((b) => new Uint8Array(b));

describe('playground examples', () => {
  it.each(EXAMPLES.map((e) => [e.id, e] as const))('%s runs on a real file', async (_, example) => {
    const [personal, simple] = await Promise.all([
      corpus('personal-data.pdf'),
      corpus('simple.pdf'),
    ]);
    const inputs = Object.fromEntries(
      example.recipe.inputs.map((input, i) => [input.id, i === 0 ? personal : simple]),
    );
    const secrets = Object.fromEntries(secretNames(example.recipe).map((n) => [n, 'secret']));
    const result = await runRecipe(example.recipe, { inputs, secrets });
    expect(result.kind).toBe(example.recipe.output.kind);
    if (result.kind === 'pdf' || result.kind === 'pdfs' || result.kind === 'images') {
      expect(resultFiles(result, 'personal').length).toBeGreaterThan(0);
    }
  });
});

describe('parseRecipe', () => {
  it('accepts an example and explains what is wrong with others', () => {
    const [first] = EXAMPLES;
    if (first === undefined) throw new Error('No example');
    expect(parseRecipe(formatRecipe(first.recipe))).toEqual({ ok: true, recipe: first.recipe });
    expect(parseRecipe('{ nope')).toMatchObject({ ok: false, error: /Not valid JSON/ });
    expect(parseRecipe('[]')).toMatchObject({ ok: false, error: 'A recipe is a JSON object.' });
    expect(parseRecipe('{"inputs":[]}')).toMatchObject({ ok: false, error: /needs "inputs"/ });
    expect(parseRecipe('{"inputs":[{}],"steps":[],"output":{}}')).toMatchObject({
      ok: false,
      error: 'Every input needs an "id".',
    });
  });
});

describe('share links', () => {
  it('carry the recipe text, accents included, and nothing else', () => {
    const text = '{"note":"Ünïcödé ✓"}';
    const hash = recipeHash(text);
    expect(hash).toMatch(/^#recipe=[A-Za-z0-9_-]+$/);
    expect(recipeFromHash(hash)).toBe(text);
    expect(recipeFromHash('#other')).toBeNull();
    expect(recipeFromHash('#recipe=%%%')).toBeNull();
  });
});

describe('secretNames', () => {
  it('finds every $secret reference once', () => {
    const recipe = parseRecipe(
      JSON.stringify({
        version: 1,
        inputs: [{ id: 'a', kind: 'pdf', password: { $secret: 'a.password' } }],
        steps: [
          {
            op: 'protect',
            args: { userPassword: { $secret: 'reader' }, ownerPassword: { $secret: 'reader' } },
          },
        ],
        output: { kind: 'pdf' },
      }),
    );
    if (!recipe.ok) throw new Error(recipe.error);
    expect(secretNames(recipe.recipe)).toEqual(['a.password', 'reader']);
  });
});
