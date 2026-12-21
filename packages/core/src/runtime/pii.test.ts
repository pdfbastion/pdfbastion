import { describe, expect, it } from 'vitest';

import type { PersonalDataType } from '../api/operations.ts';
import {
  findPii,
  luhn,
  validCard,
  validCpf,
  validDni,
  validIban,
  validNie,
  validNif,
  validNino,
  validNir,
  validSiren,
  validSiret,
  validSsn,
  validSteuerId,
} from './pii.ts';

const found = (detector: PersonalDataType, text: string): string[] =>
  findPii(text, [detector]).map((span) => span.text);

describe('checksums', () => {
  it('checks IBAN keys and lengths', () => {
    expect(validIban('FR7630006000011234567890189')).toBe(true);
    expect(validIban('DE89370400440532013000')).toBe(true);
    expect(validIban('GB82WEST12345698765432')).toBe(true);
    expect(validIban('BE68539007547034')).toBe(true);
    expect(validIban('FR7630006000011234567890188')).toBe(false);
    expect(validIban('DE8937040044053201300')).toBe(false);
    expect(validIban('ZZ89370400440532013000')).toBe(false);
  });

  it('checks Luhn and card prefixes', () => {
    expect(luhn('4111111111111111')).toBe(true);
    expect(luhn('4111111111111112')).toBe(false);
    expect(validCard('5555555555554444')).toBe(true);
    expect(validCard('378282246310005')).toBe(true);
    expect(validCard('4111111111111112')).toBe(false);
    // Luhn-valid, unknown issuer.
    expect(validCard('1234567812345670')).toBe(false);
  });

  it('checks NIR keys, Corsica included', () => {
    expect(validNir('185057800608491')).toBe(true);
    expect(validNir('293052A00501283')).toBe(true);
    expect(validNir('185057800608492')).toBe(false);
    expect(validNir('285137800608491')).toBe(false);
    expect(validNir('585057800608491')).toBe(false);
  });

  it('checks SIREN and SIRET, La Poste included', () => {
    expect(validSiren('732829320')).toBe(true);
    expect(validSiren('732829321')).toBe(false);
    expect(validSiret('73282932000074')).toBe(true);
    expect(validSiret('73282932000075')).toBe(false);
    expect(validSiret('35600000000001')).toBe(true);
    expect(validSiret('35600000000002')).toBe(false);
  });
});

describe('numbers of other countries', () => {
  it('checks the control letters of Spanish numbers', () => {
    expect(validDni('12345678Z')).toBe(true);
    expect(validDni('12345678A')).toBe(false);
    expect(validNie('X1234567L')).toBe(true);
    expect(validNie('Z1234567R')).toBe(true);
    expect(validNie('X1234567R')).toBe(false);
  });

  it('checks the keys of Portuguese, Brazilian and German tax numbers', () => {
    expect(validNif('123456789')).toBe(true);
    expect(validNif('123456780')).toBe(false);
    // A company.
    expect(validNif('501442600')).toBe(false);
    expect(validCpf('52998224725')).toBe(true);
    expect(validCpf('52998224724')).toBe(false);
    expect(validCpf('11111111111')).toBe(false);
    // The examples of the German tax office.
    expect(validSteuerId('86095742719')).toBe(true);
    expect(validSteuerId('65929970489')).toBe(true);
    expect(validSteuerId('86095742718')).toBe(false);
    expect(validSteuerId('11111111111')).toBe(false);
  });

  it('checks the parts of British and American numbers', () => {
    expect(validNino('AB123456C')).toBe(true);
    expect(validNino('GB123456C')).toBe(false);
    expect(validNino('AO123456C')).toBe(false);
    expect(validNino('AB123456E')).toBe(false);
    expect(validSsn('123456789')).toBe(true);
    for (const never of ['000456789', '666456789', '912456789', '123006789', '123450000']) {
      expect(validSsn(never), never).toBe(false);
    }
  });

  it('finds them as people write them', () => {
    expect(found('es-dni', 'DNI: 12345678Z, 12.345.678-Z o 12345678-z; no 12345678A')).toEqual([
      '12345678Z',
      '12.345.678-Z',
      '12345678-z',
    ]);
    expect(found('es-nie', 'NIE X-1234567-L, Y1234567X.')).toEqual(['X-1234567-L', 'Y1234567X']);
    expect(found('pt-nif', 'NIF 123 456 789, PT123456789, total 123.456.780')).toEqual([
      '123 456 789',
      '123456789',
    ]);
    expect(found('br-cpf', 'CPF 529.982.247-25 ou 52998224725')).toEqual([
      '529.982.247-25',
      '52998224725',
    ]);
    expect(found('de-steuer-id', 'Steuer-ID: 86 095 742 719, IdNr. 86095742719')).toEqual([
      '86 095 742 719',
      '86095742719',
    ]);
    expect(found('gb-nino', 'NI number AB 12 34 56 C, or ab123456c')).toEqual([
      'AB 12 34 56 C',
      'ab123456c',
    ]);
    expect(found('us-ssn', 'SSN 123-45-6789, 123 45 6789, not 123456789 or 123-45 6789')).toEqual([
      '123-45-6789',
      '123 45 6789',
    ]);
  });

  it('leaves longer numbers and amounts alone', () => {
    const text =
      'Ref 0012345678Z9, 9123-45-6789, 123-45-6789-1, 1.529.982.247-25, +86095742719, EUR 123.456.789,00';
    for (const detector of [
      'es-dni',
      'es-nie',
      'pt-nif',
      'br-cpf',
      'de-steuer-id',
      'gb-nino',
      'us-ssn',
    ] as const) {
      expect(found(detector, text), detector).toEqual([]);
    }
  });
});

describe('detectors in text', () => {
  it('finds emails', () => {
    expect(found('email', 'Write to jane.doe+cv@mail.example.co.uk, or bob@ex.com.')).toEqual([
      'jane.doe+cv@mail.example.co.uk',
      'bob@ex.com',
    ]);
    expect(found('email', 'Not an address: @handle, a@b, x@y.z')).toEqual([]);
  });

  it('finds phones in international and French formats', () => {
    expect(
      found(
        'phone',
        'Call +33 1 23 45 67 89, +33 (0)6 12 34 56 78, 0033 612345678 or 06.12.34.56.78.',
      ),
    ).toEqual(['+33 1 23 45 67 89', '+33 (0)6 12 34 56 78', '0033 612345678', '06.12.34.56.78']);
    expect(found('phone', 'US +1 (415) 555-0132; UK +44 20 7946 0958; DE +49 30 1234567')).toEqual([
      '+1 (415) 555-0132',
      '+44 20 7946 0958',
      '+49 30 1234567',
    ]);
    // A French number followed by a postcode keeps its 9 digits.
    expect(found('phone', 'Tel +33 1 23 45 67 89 75001 Paris')).toEqual(['+33 1 23 45 67 89']);
    expect(found('phone', 'Total 1 234,56 €, ref 0123456, +33 12, 01 23 45 67')).toEqual([]);
  });

  it('finds IBANs with or without spaces, and only valid ones', () => {
    expect(
      found(
        'iban',
        'IBAN: FR76 3000 6000 0112 3456 7890 189 Paris. Also DE89370400440532013000 and FR76 3000 6000 0112 3456 7890 188.',
      ),
    ).toEqual(['FR76 3000 6000 0112 3456 7890 189', 'DE89370400440532013000']);
  });

  it('finds card numbers that pass Luhn', () => {
    expect(
      found(
        'credit-card',
        'Card 4111 1111 1111 1111, amex 3782-822463-10005, bad 4111 1111 1111 1112',
      ),
    ).toEqual(['4111 1111 1111 1111', '3782-822463-10005']);
    expect(found('credit-card', 'Order 41111111111111112345')).toEqual([]);
  });

  it('finds NIRs written with spaces', () => {
    expect(
      found(
        'fr-nir',
        'N° SS : 1 85 05 78 006 084 91 ; Corse 2 93 05 2A 005 012 83 ; faux 1 85 05 78 006 084 92',
      ),
    ).toEqual(['1 85 05 78 006 084 91', '2 93 05 2A 005 012 83']);
  });

  it('finds a SIRET once, not its SIREN', () => {
    expect(findPii('SIRET 732 829 320 00074, SIREN 732 829 320', ['fr-siren', 'fr-siret'])).toEqual(
      [
        { index: 6, text: '732 829 320 00074', detector: 'fr-siret' },
        { index: 31, text: '732 829 320', detector: 'fr-siren' },
      ],
    );
    expect(found('fr-siren', 'Invoice 732 829 321, amount 1.732.829.320')).toEqual([]);
  });

  it('finds birth dates after a label only, in six languages', () => {
    const text = [
      'Date of birth: 12/03/1985',
      'Born on March 4, 1990',
      'Née le 1er janvier 1979 à Lyon',
      'Fecha de nacimiento: 7 de mayo de 1988',
      'Geboren am 12. März 1975',
      'Data de nascimento: 1980-11-30',
      'تاريخ الميلاد: ١٢/٠٣/١٩٨٥',
      'Invoice date: 12/03/2024',
      'Signed on 4 March 2024',
    ].join('\n');
    expect(found('date-of-birth', text)).toEqual([
      '12/03/1985',
      'March 4, 1990',
      '1er janvier 1979',
      '7 de mayo de 1988',
      '12. März 1975',
      '1980-11-30',
      '١٢/٠٣/١٩٨٥',
    ]);
  });
});

describe('spans', () => {
  it('start where the text is', () => {
    const text = 'Mail jane@ex.com or call 06 12 34 56 78, born 12/03/1985';
    for (const span of findPii(text, ['email', 'phone'])) {
      expect(text.slice(span.index, span.index + span.text.length)).toBe(span.text);
    }
    const dob = findPii('Date of birth: 12/03/1985', ['date-of-birth']);
    expect(dob).toEqual([{ index: 15, text: '12/03/1985', detector: 'date-of-birth' }]);
  });
});
