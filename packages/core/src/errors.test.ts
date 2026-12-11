import { describe, expect, it } from 'vitest';

import { ERROR_CODES, PdfBastionError, isPdfBastionError } from './errors.ts';

describe('PdfBastionError', () => {
  it('carries a stable code, details and cause', () => {
    const cause = new Error('engine said no');
    const error = new PdfBastionError('PAGE_OUT_OF_RANGE', 'Page 12 does not exist.', {
      details: { page: 12, pageCount: 10 },
      cause,
    });

    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('PdfBastionError');
    expect(error.code).toBe('PAGE_OUT_OF_RANGE');
    expect(error.message).toBe('Page 12 does not exist.');
    expect(error.details).toEqual({ page: 12, pageCount: 10 });
    expect(error.cause).toBe(cause);
  });

  it('defaults details to an empty object and has no cause', () => {
    const error = new PdfBastionError('INTERNAL', 'x');
    expect(error.details).toEqual({});
    expect('cause' in error).toBe(false);
  });

  it('lists every code once', () => {
    expect(new Set(ERROR_CODES).size).toBe(ERROR_CODES.length);
  });
});

describe('isPdfBastionError', () => {
  const error = new PdfBastionError('WRONG_PASSWORD', 'Wrong password.');

  it('recognizes instances, optionally by code', () => {
    expect(isPdfBastionError(error)).toBe(true);
    expect(isPdfBastionError(error, 'WRONG_PASSWORD')).toBe(true);
    expect(isPdfBastionError(error, 'ABORTED')).toBe(false);
  });

  it('recognizes errors from another realm or bundle copy (structured clone)', () => {
    const cloned: unknown = structuredClone({ name: error.name, code: error.code, message: 'x' });
    expect(isPdfBastionError(cloned, 'WRONG_PASSWORD')).toBe(true);
  });

  it('rejects other values', () => {
    for (const value of [
      null,
      undefined,
      'PdfBastionError',
      new Error('x'),
      { name: 'PdfBastionError', code: 'NOT_A_CODE' },
      { name: 'TypeError', code: 'INTERNAL' },
    ]) {
      expect(isPdfBastionError(value)).toBe(false);
    }
  });
});
