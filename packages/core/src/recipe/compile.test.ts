import { describe, expect, it } from 'vitest';

import { isPdfBastionError } from '../errors.ts';
import { pdf } from '../pipeline.ts';

const a = new Uint8Array([1]);
const b = new Uint8Array([2]);

describe('toRecipe', () => {
  it('references inputs by id, in order of appearance, without bytes', () => {
    const recipe = pdf(a)
      .merge([b, { input: a }])
      .rotate({ degrees: 90 })
      .toRecipe();
    expect(recipe).toEqual({
      version: 1,
      inputs: [
        { id: 'input-1', kind: 'pdf' },
        { id: 'input-2', kind: 'pdf' },
      ],
      steps: [
        { op: 'merge', args: { inputs: [{ $input: 'input-2' }, { $input: 'input-1' }] } },
        { op: 'rotate', args: { degrees: 90 } },
      ],
      output: { kind: 'pdf' },
    });
    expect(JSON.stringify(recipe)).not.toContain('"0"');
  });

  it('keeps explicit ids and moves passwords to secrets', () => {
    const recipe = pdf(a, { id: 'contract', password: 'pw' })
      .merge([{ input: b, id: 'annex', password: 'other' }])
      .protect({ userPassword: 'user', ownerPassword: { $secret: 'vault' } })
      .toRecipe();
    expect(recipe.inputs).toEqual([
      { id: 'contract', kind: 'pdf', password: { $secret: 'contract.password' } },
      { id: 'annex', kind: 'pdf', password: { $secret: 'annex.password' } },
    ]);
    expect(recipe.steps[1]).toEqual({
      op: 'protect',
      args: { userPassword: { $secret: 'userPassword' }, ownerPassword: { $secret: 'vault' } },
    });
    expect(JSON.stringify(recipe)).not.toMatch(/"pw"|"other"|"user"/);
  });

  it('inlines secrets only when asked', () => {
    const recipe = pdf(a, { password: 'pw' })
      .protect({ userPassword: 'user' })
      .toRecipe({ includeSecrets: true });
    expect(recipe.inputs[0]).toEqual({ id: 'input-1', kind: 'pdf', password: 'pw' });
    expect(recipe.steps[0]?.args).toEqual({ userPassword: 'user' });
  });

  it('serializes dates, regular expressions and image inputs', () => {
    const recipe = pdf(a)
      .setMetadata({ creationDate: new Date('2026-02-03T04:05:06.000Z'), title: null })
      .redact({ patterns: [/\d{4}/gi] })
      .addImage({ image: b, at: { x: 1, y: 2 } })
      .toRecipe();
    expect(recipe.steps.map((s) => s.args)).toEqual([
      { creationDate: '2026-02-03T04:05:06.000Z', title: null },
      { patterns: [{ source: '\\d{4}', flags: 'gi' }] },
      { image: { $input: 'input-2' }, at: { x: 1, y: 2 } },
    ]);
    expect(recipe.inputs[1]).toEqual({ id: 'input-2', kind: 'image' });
  });

  it('is immutable: branching a pipeline does not change the original', () => {
    const base = pdf(a).rotate({ degrees: 90 });
    const left = base.extractPages([1]);
    const right = base.removePages([1]);
    expect(base.toRecipe().steps).toHaveLength(1);
    expect(left.toRecipe().steps[1]?.op).toBe('extractPages');
    expect(right.toRecipe().steps[1]?.op).toBe('removePages');
  });

  it('rejects file data outside file fields and duplicate ids', () => {
    const errors: unknown[] = [];
    for (const build of [
      () =>
        pdf(a)
          .setMetadata({ title: a as never })
          .toRecipe(),
      () =>
        pdf(a, { id: 'x' })
          .merge([{ input: b, id: 'x' }])
          .toRecipe(),
      () =>
        pdf(a)
          .rotate({ degrees: Number.NaN as never })
          .toRecipe(),
    ]) {
      try {
        build();
      } catch (error) {
        errors.push(error);
      }
    }
    expect(errors.map((e) => isPdfBastionError(e, 'INVALID_ARGUMENT'))).toEqual([true, true, true]);
  });

  it('is not thenable', () => {
    expect('then' in pdf(a)).toBe(false);
  });
});
