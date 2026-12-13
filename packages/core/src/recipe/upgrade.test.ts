/** Recipes of version 1 (PDF Bastion 0.1 to 0.4): every name that changed, and the angles. */
import { describe, expect, it } from 'vitest';

import type { RecipeV1 } from '../api/recipe.ts';
import { parseRecipe } from './schema.ts';

const recipe = (version: number, op: string, args: RecipeV1['steps'][number]['args']): unknown => ({
  version,
  inputs: [{ id: 'main', kind: 'pdf' }],
  steps: [{ op, args }],
  output: { kind: 'pdf', options: { deterministic: true } },
});

const area = { x: 1, y: 2, width: 3, height: 4 };

const CHANGES: [string, object, string, object][] = [
  ['extract', { pages: [2] }, 'extractPages', { pages: [2] }],
  ['addAnnotation', { annotations: [] }, 'addAnnotations', { annotations: [] }],
  ['addFormField', { fields: [] }, 'addFormFields', { fields: [] }],
  ['pageNumbers', { startAt: 5, size: 9 }, 'pageNumbers', { start: 5, size: 9 }],
  ['sanitize', { embeddedFiles: false }, 'sanitize', { attachments: false }],
  ['signVisual', { page: 3, area }, 'signVisual', { pages: [3], area }],
  ['signVisual', { page: 'last', area }, 'signVisual', { pages: 'last', area }],
  ['signVisual', { page: 'all', area }, 'signVisual', { pages: 'all', area }],
  [
    'redact',
    { areas: [{ page: 1, rect: area }], text: ['x'] },
    'redact',
    { areas: [{ page: 1, area }], text: ['x'] },
  ],
  ['addText', { text: 'a', rotate: 30 }, 'addText', { text: 'a', rotate: -30 }],
  ['watermark', { text: 'a', rotate: -10.5 }, 'watermark', { text: 'a', rotate: 10.5 }],
  ['watermark', { text: 'a', rotate: 0 }, 'watermark', { text: 'a', rotate: 0 }],
  // Nothing to change: the default angle looks the same, and pages already turned clockwise.
  ['watermark', { text: 'a' }, 'watermark', { text: 'a' }],
  ['rotate', { degrees: 90 }, 'rotate', { degrees: 90 }],
];

describe('recipes of version 1', () => {
  it.each(CHANGES)('%s %j becomes %s %j', (op, args, newOp, newArgs) => {
    const old = recipe(1, op, args as never);
    const copy = structuredClone(old);
    expect(parseRecipe(old)).toStrictEqual(recipe(2, newOp, newArgs as never));
    // The caller's recipe is not modified.
    expect(old).toStrictEqual(copy);
  });

  it('leaves values of the wrong type to the checks of each operation', () => {
    for (const [op, args] of [
      ['redact', { areas: 'all' }],
      ['redact', { areas: [null, 3] }],
      ['watermark', { rotate: 'left' }],
    ] as const) {
      expect(parseRecipe(recipe(1, op, args)).steps).toEqual([{ op, args }]);
    }
  });

  it('does not convert recipes of version 2', () => {
    const current = recipe(2, 'watermark', { text: 'a', rotate: 30 });
    expect(parseRecipe(current)).toStrictEqual(current);
    expect(parseRecipe(recipe(2, 'extract', {})).steps[0]?.op).toBe('extract');
  });
});
