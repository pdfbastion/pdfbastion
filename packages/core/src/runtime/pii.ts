/**
 * Personal-data detectors (`redact({ detect })`, `PdfDocument.findPersonalData`). Each one finds
 * candidates with a pattern and keeps those that pass its checks (checksums, lengths, a birth
 * label before a date). Spaces, dots and dashes inside numbers are allowed, as people write them.
 */
import type { PersonalDataType } from '../api/operations.ts';
import { regexMatcher, type Span, type TextMatcher } from './text-pattern.ts';

/** Every built-in detector. @internal */
export const PERSONAL_DATA_TYPES: readonly PersonalDataType[] = [
  'email',
  'phone',
  'iban',
  'credit-card',
  'fr-nir',
  'fr-siret',
  'fr-siren',
  'es-dni',
  'es-nie',
  'pt-nif',
  'br-cpf',
  'de-steuer-id',
  'gb-nino',
  'us-ssn',
  'date-of-birth',
];

const digitsOf = (text: string): string => text.replace(/\D/g, '');

/** Luhn checksum over a string of digits. @internal */
export function luhn(digits: string): boolean {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let digit = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
  }
  return digits.length > 0 && sum % 10 === 0;
}

/** Remainder of a long decimal number by 97, digit by digit. */
function mod97(digits: string): number {
  let rest = 0;
  for (const digit of digits) rest = (rest * 10 + Number(digit)) % 97;
  return rest;
}

/** IBAN lengths by country (SWIFT IBAN registry). */
const IBAN_LENGTHS: Readonly<Record<string, number>> = {
  AD: 24,
  AE: 23,
  AL: 28,
  AT: 20,
  AZ: 28,
  BA: 20,
  BE: 16,
  BG: 22,
  BH: 22,
  BI: 27,
  BR: 29,
  BY: 28,
  CH: 21,
  CR: 22,
  CY: 28,
  CZ: 24,
  DE: 22,
  DJ: 27,
  DK: 18,
  DO: 28,
  EE: 20,
  EG: 29,
  ES: 24,
  FI: 18,
  FK: 18,
  FO: 18,
  FR: 27,
  GB: 22,
  GE: 22,
  GI: 23,
  GL: 18,
  GR: 27,
  GT: 28,
  HN: 28,
  HR: 21,
  HU: 28,
  IE: 22,
  IL: 23,
  IQ: 23,
  IS: 26,
  IT: 27,
  JO: 30,
  KW: 30,
  KZ: 20,
  LB: 28,
  LC: 32,
  LI: 21,
  LT: 20,
  LU: 20,
  LV: 21,
  LY: 25,
  MC: 27,
  MD: 24,
  ME: 22,
  MK: 19,
  MN: 20,
  MR: 27,
  MT: 31,
  MU: 30,
  NI: 28,
  NL: 18,
  NO: 15,
  OM: 23,
  PK: 24,
  PL: 28,
  PS: 29,
  PT: 25,
  QA: 29,
  RO: 24,
  RS: 22,
  RU: 33,
  SA: 24,
  SC: 31,
  SD: 18,
  SE: 24,
  SI: 19,
  SK: 24,
  SM: 27,
  SO: 23,
  ST: 25,
  SV: 28,
  TL: 23,
  TN: 24,
  TR: 26,
  UA: 29,
  VA: 22,
  VG: 24,
  XK: 20,
  YE: 30,
};

/** Whether an IBAN, spaces removed, has its country's length and a valid mod-97 key. @internal */
export function validIban(compact: string): boolean {
  const iban = compact.toUpperCase();
  if (IBAN_LENGTHS[iban.slice(0, 2)] !== iban.length || !/^[A-Z]{2}\d{2}[A-Z0-9]+$/.test(iban)) {
    return false;
  }
  const rearranged = iban.slice(4) + iban.slice(0, 4);
  const digits = [...rearranged].map((c) => (/\d/.test(c) ? c : String(c.charCodeAt(0) - 55)));
  return mod97(digits.join('')) === 1;
}

const isAlnum = (c: string | undefined): boolean => c !== undefined && /[A-Za-z0-9]/.test(c);

/** IBANs: the country's exact length read after the country code, single spaces allowed. */
const iban: TextMatcher = {
  find: (text) => {
    const spans: Span[] = [];
    let from = 0;
    for (const match of text.matchAll(/\b([A-Za-z]{2})\d{2}/g)) {
      if (match.index < from) continue;
      const length = IBAN_LENGTHS[(match[1] ?? '').toUpperCase()];
      if (!length) continue;
      let compact = '';
      let end = match.index;
      while (end < text.length && compact.length < length) {
        const c = text[end];
        if (isAlnum(c)) {
          compact += c;
          end++;
        } else if (c === ' ' && isAlnum(text[end + 1]) && compact.length > 0) {
          end++;
        } else {
          break;
        }
      }
      if (compact.length !== length || isAlnum(text[end]) || !validIban(compact)) continue;
      spans.push({ index: match.index, text: text.slice(match.index, end) });
      from = end;
    }
    return spans;
  },
};

/** Card numbers: 13–19 digits with an issuer prefix, Luhn checksum. @internal */
export function validCard(digits: string): boolean {
  if (digits.length < 13 || digits.length > 19 || !luhn(digits)) return false;
  const two = Number(digits.slice(0, 2));
  const four = Number(digits.slice(0, 4));
  return (
    digits.startsWith('4') || // Visa
    (two >= 51 && two <= 55) ||
    (four >= 2221 && four <= 2720) || // Mastercard
    two === 34 ||
    two === 37 || // American Express
    two === 36 ||
    two === 38 ||
    two === 30 || // Diners Club
    digits.startsWith('6011') ||
    two === 65 ||
    (four >= 6440 && four <= 6499) || // Discover
    two === 35 || // JCB
    two === 62 // UnionPay
  );
}

const card = regexMatcher(/(?:^|[^\d.,])(?<v>\d(?:[ -]?\d){12,18})(?!\d|[.,]\d)/g, {
  group: 'v',
  accept: (text) => validCard(digitsOf(text)),
});

/** French social security number: 13 characters (2A/2B for Corsica) and a key. @internal */
export function validNir(compact: string): boolean {
  const nir = compact.toUpperCase();
  if (!/^[1-478]\d{4}(?:\d{2}|2A|2B)\d{6}\d{2}$/.test(nir)) return false;
  const month = Number(nir.slice(3, 5));
  if (month === 0 || (month > 12 && month < 20)) return false;
  const body = nir.slice(0, 13).replace('2A', '19').replace('2B', '18');
  const key = Number(nir.slice(13));
  return key === 97 - mod97(body);
}

const nir = regexMatcher(
  /(?:^|[^\dA-Za-z])(?<v>[1-478][ .]?\d{2}[ .]?\d{2}[ .]?(?:\d{2}|2[AaBb])[ .]?\d{3}[ .]?\d{3}[ .]?\d{2})(?![\dA-Za-z])/g,
  { group: 'v', accept: (text) => validNir(text.replace(/[ .]/g, '')) },
);

/** SIRET: 14 digits, Luhn checksum; La Poste's establishments use a digit sum instead. @internal */
export function validSiret(digits: string): boolean {
  if (!/^\d{14}$/.test(digits)) return false;
  if (digits.startsWith('356000000')) {
    return [...digits].reduce((sum, d) => sum + Number(d), 0) % 5 === 0;
  }
  return luhn(digits);
}

/** SIREN: 9 digits, Luhn checksum. @internal */
export const validSiren = (digits: string): boolean => /^\d{9}$/.test(digits) && luhn(digits);

const siret = regexMatcher(/(?:^|[^\d.])(?<v>\d{3}[ .]?\d{3}[ .]?\d{3}[ .]?\d{5})(?!\d|\.\d)/g, {
  group: 'v',
  accept: (text) => validSiret(digitsOf(text)),
});
const siren = regexMatcher(/(?:^|[^\d.])(?<v>\d{3}[ .]?\d{3}[ .]?\d{3})(?!\d|\.\d)/g, {
  group: 'v',
  accept: (text) => validSiren(digitsOf(text)),
});

const DNI_LETTERS = 'TRWAGMYFPDXBNJZSQVHLCKE';

/** Spanish identity number: 8 digits and their control letter. @internal */
export function validDni(compact: string): boolean {
  const dni = compact.toUpperCase();
  return /^\d{8}[A-Z]$/.test(dni) && DNI_LETTERS[Number(dni.slice(0, 8)) % 23] === dni[8];
}

/** Spanish number of foreigners: X, Y or Z, 7 digits and a control letter. @internal */
export function validNie(compact: string): boolean {
  const nie = compact.toUpperCase();
  return /^[XYZ]\d{7}[A-Z]$/.test(nie) && validDni(`${'XYZ'.indexOf(nie[0] ?? '')}${nie.slice(1)}`);
}

const compactOf = (text: string): string => text.replace(/[ .-]/g, '');

const dni = regexMatcher(
  /(?:^|[^\dA-Za-z.])(?<v>\d{2}[ .]?\d{3}[ .]?\d{3}[ -]?[A-Za-z])(?![\dA-Za-z])/g,
  { group: 'v', accept: (text) => validDni(compactOf(text)) },
);
const nie = regexMatcher(
  /(?:^|[^\dA-Za-z])(?<v>[XYZxyz][ -]?\d{1}[ .]?\d{3}[ .]?\d{3}[ -]?[A-Za-z])(?![\dA-Za-z])/g,
  { group: 'v', accept: (text) => validNie(compactOf(text)) },
);

/** Portuguese tax number of a person: 9 digits, the last one a mod-11 key. @internal */
export function validNif(digits: string): boolean {
  // 1, 2 and 3 for residents, 45 for non-residents; the others are companies and public bodies.
  if (!/^(?:[123]\d|45)\d{7}$/.test(digits)) return false;
  let sum = 0;
  for (let i = 0; i < 8; i++) sum += Number(digits[i]) * (9 - i);
  const rest = sum % 11;
  return Number(digits[8]) === (rest < 2 ? 0 : 11 - rest);
}

const nif = regexMatcher(/(?:^|[^\d.A-Za-z]|\bPT ?)(?<v>\d{3}[ .]?\d{3}[ .]?\d{3})(?!\d|[.,]\d)/g, {
  group: 'v',
  accept: (text) => validNif(digitsOf(text)),
});

/** Brazilian tax number of a person: 9 digits and two mod-11 keys. @internal */
export function validCpf(digits: string): boolean {
  // The same digit eleven times passes the keys, and is given to nobody.
  if (!/^\d{11}$/.test(digits) || /^(\d)\1{10}$/.test(digits)) return false;
  const key = (length: number): number => {
    let sum = 0;
    for (let i = 0; i < length; i++) sum += Number(digits[i]) * (length + 1 - i);
    return ((sum * 10) % 11) % 10;
  };
  return key(9) === Number(digits[9]) && key(10) === Number(digits[10]);
}

const cpf = regexMatcher(/(?:^|[^\d.,+])(?<v>\d{3}[ .]?\d{3}[ .]?\d{3}[ -]?\d{2})(?!\d|[.,]\d)/g, {
  group: 'v',
  accept: (text) => validCpf(digitsOf(text)),
});

/**
 * German tax number of a person: 11 digits, the last one a key (ISO 7064, mod 11,10). Among the
 * first ten, one digit comes two or three times, and the others at most once.
 *
 * @internal
 */
export function validSteuerId(digits: string): boolean {
  if (!/^[1-9]\d{10}$/.test(digits)) return false;
  const counts = new Map<string, number>();
  for (const digit of digits.slice(0, 10)) counts.set(digit, (counts.get(digit) ?? 0) + 1);
  const repeated = [...counts.values()].filter((count) => count > 1);
  if (repeated.length !== 1 || (repeated[0] ?? 0) > 3) return false;
  let product = 10;
  for (const digit of digits.slice(0, 10)) {
    const sum = (Number(digit) + product) % 10 || 10;
    product = (sum * 2) % 11;
  }
  return Number(digits[10]) === (11 - product) % 10;
}

const steuerId = regexMatcher(
  /(?:^|[^\d.,+])(?<v>\d{2}[ .]?\d{3}[ .]?\d{3}[ .]?\d{3})(?!\d|[.,]\d)/g,
  { group: 'v', accept: (text) => validSteuerId(digitsOf(text)) },
);

/** British National Insurance number. It has no key, but rules on its letters. @internal */
export function validNino(compact: string): boolean {
  const value = compact.toUpperCase();
  return (
    /^[A-CEGHJ-PR-TW-Z][A-CEGHJ-NPR-TW-Z]\d{6}[A-D]$/.test(value) &&
    !/^(?:BG|GB|KN|NK|NT|TN|ZZ)/.test(value)
  );
}

const nino = regexMatcher(
  /(?:^|[^\dA-Za-z])(?<v>[A-Za-z]{2}[ -]?\d{2}[ -]?\d{2}[ -]?\d{2}[ -]?[A-Da-d])(?![\dA-Za-z])/g,
  { group: 'v', accept: (text) => validNino(compactOf(text)) },
);

/** American social security number. It has no key, but some parts are never given. @internal */
export const validSsn = (digits: string): boolean =>
  /^(?!000|666|9)\d{3}(?!00)\d{2}(?!0000)\d{4}$/.test(digits);

/** With its dashes or spaces only: nothing else tells nine digits from any other number. */
const ssn = regexMatcher(/(?:^|[^\d.,+-])(?<v>\d{3}(?<s>[ -])\d{2}\k<s>\d{4})(?![\d-]|[.,]\d)/g, {
  group: 'v',
  accept: (text) => validSsn(digitsOf(text)),
});

const email = regexMatcher(
  /(?:^|[^\w.%+-])(?<v>[A-Za-z0-9][A-Za-z0-9._%+-]{0,63}@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)*\.[A-Za-z]{2,24})(?![A-Za-z0-9-])/g,
  { group: 'v' },
);

/** Country calling codes of one and two digits (ITU-T E.164); the others have three. */
const ONE_DIGIT_CODES = new Set(['1', '7']);
const TWO_DIGIT_CODES = new Set(
  (
    '20 27 30 31 32 33 34 36 39 40 41 43 44 45 46 47 48 49 51 52 53 54 55 56 57 58 ' +
    '60 61 62 63 64 65 66 81 82 84 86 90 91 92 93 94 95 98'
  ).split(' '),
);
/** National number lengths for common countries, to stop before a following number. */
const NATIONAL_LENGTHS: Readonly<Record<string, readonly number[]>> = {
  '1': [10],
  '7': [10],
  '31': [9],
  '32': [8, 9],
  '33': [9],
  '34': [9],
  '41': [9],
  '44': [9, 10],
  '212': [9],
  '213': [8, 9],
  '216': [8],
  '351': [9],
  '352': [6, 7, 8, 9, 10, 11],
  '377': [8, 9],
};

/** Splits international digits into country code and national number, if the length fits. */
function internationalNumber(digits: string): boolean {
  const codeLength = ONE_DIGIT_CODES.has(digits.slice(0, 1))
    ? 1
    : TWO_DIGIT_CODES.has(digits.slice(0, 2))
      ? 2
      : 3;
  const code = digits.slice(0, codeLength);
  const national = digits.length - codeLength;
  const lengths = NATIONAL_LENGTHS[code];
  if (lengths) return lengths.includes(national);
  return national >= 6 && digits.length <= 15;
}

const SEPARATOR = String.raw`[ .\-\u00a0]?`;
/** One group of an international number: an optional `(0)` trunk prefix, then `123` or `(123)`. */
const PHONE_GROUP = new RegExp(String.raw`^(?:${SEPARATOR}\(0\))?${SEPARATOR}(?:\(\d+\)|\d+)`);

/** `+CC` or `00CC`, then digit groups; the longest reading that is a valid number. */
const internationalPhone: TextMatcher = {
  find: (text) => {
    const spans: Span[] = [];
    let from = 0;
    for (const match of text.matchAll(/(?:^|[^\w+])(?<v>\+|00)(?=\d)/g)) {
      const begin = match.index + match[0].length - (match.groups?.['v']?.length ?? 0);
      if (begin < from) continue;
      const start = match.index + match[0].length;
      let consumed = 0;
      let digits = '';
      const stops: { end: number; digits: string }[] = [];
      for (;;) {
        const piece = PHONE_GROUP.exec(text.slice(start + consumed));
        if (!piece || (consumed === 0 && !/^\d/.test(piece[0]))) break;
        digits += digitsOf(piece[0].replace('(0)', ''));
        consumed += piece[0].length;
        if (digits.length > 15) break;
        stops.push({ end: start + consumed, digits });
      }
      const stop = stops.reverse().find((s) => internationalNumber(s.digits));
      if (!stop) continue;
      spans.push({ index: begin, text: text.slice(begin, stop.end) });
      from = stop.end;
    }
    return spans;
  },
};

/** French national numbers: 0, then 9 digits in pairs. */
const frenchPhone = regexMatcher(
  new RegExp(String.raw`(?:^|[^\d+.,])(?<v>0[1-9](?:${SEPARATOR}\d{2}){4})(?!\d|[.,]\d)`, 'g'),
  { group: 'v' },
);

const phone: TextMatcher = {
  find: (text) => [...internationalPhone.find(text), ...frenchPhone.find(text)],
};

const MONTHS = [
  // English
  'january february march april may june july august september october november december',
  'jan feb mar apr jun jul aug sep sept oct nov dec',
  // French
  'janvier février fevrier mars avril mai juin juillet août aout septembre octobre novembre décembre decembre',
  'janv févr fevr avr juil déc',
  // Spanish
  'enero febrero marzo abril mayo junio julio agosto septiembre setiembre octubre noviembre diciembre',
  'ene abr ago dic',
  // German
  'januar jänner februar märz maerz april mai juni juli august september oktober november dezember',
  'jän mär okt dez',
  // Portuguese
  'janeiro fevereiro março marco abril maio junho julho agosto setembro outubro novembro dezembro',
  'fev set out',
  // Arabic (Egyptian/Gulf and Levantine names)
  'يناير فبراير مارس أبريل ابريل مايو يونيو يوليو أغسطس اغسطس سبتمبر أكتوبر اكتوبر نوفمبر ديسمبر',
  'كانون_الثاني شباط آذار نيسان أيار حزيران تموز آب أيلول تشرين_الأول تشرين_الثاني كانون_الأول',
]
  .join(' ')
  .split(' ')
  .map((month) => month.replace('_', ' '));

const BIRTH_LABELS = [
  // English
  'date of birth',
  'birth date',
  'birthdate',
  'birthday',
  'born on',
  'born',
  'd\\.o\\.b\\.?',
  'dob',
  // French
  'date de naissance',
  'née? le',
  'née?',
  'naissance',
  // Spanish
  'fecha de nacimiento',
  'f\\. de nacimiento',
  'nacid[oa] el',
  'nacid[oa]',
  // German
  'geburtsdatum',
  'geburtstag',
  'geboren am',
  'geboren',
  'geb\\.',
  // Portuguese
  'data de nascimento',
  'nascid[oa] em',
  'nascid[oa]',
  'nasc\\.',
  // Arabic
  'تاريخ الميلاد',
  'تاريخ الولادة',
  'مواليد',
  'ولدت? في',
];

const escape = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const D = '[0-9٠-٩]';
const monthNames = [...new Set(MONTHS)]
  .sort((a, b) => b.length - a.length)
  .map(escape)
  .join('|');
const DATE = [
  // 12/03/1985, 12.03.85, 12-3-1985
  String.raw`${D}{1,2}[./\-]${D}{1,2}[./\-](?:${D}{4}|${D}{2})`,
  // 1985-03-12
  String.raw`${D}{4}[./\-]${D}{1,2}[./\-]${D}{1,2}`,
  // 12 March 1985, 1er mars 1985, 12 de marzo de 1985, 12. März 1985
  String.raw`${D}{1,2}(?:er|st|nd|rd|th|º|°)?\.?\s*(?:de\s+)?(?:${monthNames})\.?\s*(?:de\s+)?,?\s*${D}{4}`,
  // March 12, 1985
  String.raw`(?:${monthNames})\.?\s+${D}{1,2}(?:st|nd|rd|th)?,?\s+${D}{4}`,
].join('|');

/** A date right after a birth label (up to 40 characters between them, digits excluded). */
const dateOfBirth = regexMatcher(
  new RegExp(
    String.raw`(?:^|[^\p{L}])(?:${BIRTH_LABELS.join('|')})(?![\p{L}])[^\d٠-٩]{0,40}?(?<date>${DATE})(?![\p{L}\d])`,
    'giu',
  ),
  { group: 'date' },
);

const MATCHERS: Readonly<Record<PersonalDataType, TextMatcher>> = {
  email,
  phone,
  iban,
  'credit-card': card,
  'fr-nir': nir,
  'fr-siret': siret,
  'fr-siren': siren,
  'es-dni': dni,
  'es-nie': nie,
  'pt-nif': nif,
  'br-cpf': cpf,
  'de-steuer-id': steuerId,
  'gb-nino': nino,
  'us-ssn': ssn,
  'date-of-birth': dateOfBirth,
};

/** The matcher of a detector. @internal */
export function piiMatcher(detector: PersonalDataType): TextMatcher {
  return MATCHERS[detector];
}

/** A detection in a text. @internal */
export interface PiiSpan extends Span {
  readonly detector: PersonalDataType;
}

/**
 * What the detectors find in `text`, in order. A span inside a longer one is left out (a SIREN
 * inside a SIRET), and of two equal spans the first detector in `detectors` wins.
 *
 * @internal
 */
export function findPii(text: string, detectors: readonly PersonalDataType[]): PiiSpan[] {
  const spans = [...new Set(detectors)]
    .flatMap((detector) => MATCHERS[detector].find(text).map((span) => ({ ...span, detector })))
    .sort((a, b) => a.index - b.index || b.text.length - a.text.length);
  const kept: PiiSpan[] = [];
  let end = -1;
  for (const span of spans) {
    const spanEnd = span.index + span.text.length;
    if (spanEnd <= end) continue;
    kept.push(span);
    end = Math.max(end, spanEnd);
  }
  return kept;
}
