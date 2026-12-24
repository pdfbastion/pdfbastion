import type { SignatureReport } from '@pdfbastion/secure';
import { describe, expect, it } from 'vitest';

import { formatReports } from './verify.ts';

const report: SignatureReport = {
  subFilter: 'ETSI.CAdES.detached',
  intact: true,
  coversWholeFile: true,
  status: 'valid',
  problems: [],
};
const time = new Date('2030-01-02T03:04:05Z');
const authority = {
  subject: 'CN=Authority\u001b[2J',
  issuer: 'CN=Root',
  serialNumber: '01',
  validFrom: time,
  validTo: time,
};

describe('formatReports', () => {
  it.each([
    [{ time, authority, intact: true }, 'authority not checked (see --trust)'],
    [{ time, authority, intact: true, trusted: true }, 'trusted'],
    [{ time, authority, intact: true, trusted: false }, 'authority not trusted'],
    [{ time, authority, intact: false, trusted: false }, 'wrong or not supported'],
  ])('says what a timestamp is worth', (timestamp, state) => {
    const text = formatReports([{ ...report, timestamp }]);
    expect(text).toContain('  Timestamp:  2030-01-02T03:04:05.000Z by CN=Authority');
    expect(text).toContain(`, ${state}\n`);
    // Control characters in the file could rewrite the terminal.
    expect(text).not.toContain('\u001b');
  });

  it('says nothing of a timestamp that is not there', () => {
    expect(formatReports([report])).not.toContain('Timestamp');
  });
});
