/** Tables as CSV, for spreadsheets. */
import type { Table } from './api/results.ts';
import { PdfBastionError } from './errors.ts';

/** @public */
export interface TableToCSVOptions {
  /** Between two cells. Default `','`. Excel expects `';'` where numbers are written `1,5`. */
  readonly separator?: ',' | ';' | '\t' | '|';
  /**
   * Leave the cells that a spreadsheet would run as formulas as they are. Default `false`: they get
   * a `'` in front. Only turn it on for a file that no spreadsheet will open, or that you trust.
   */
  readonly keepFormulas?: boolean;
}

const SEPARATORS: readonly unknown[] = [',', ';', '\t', '|'];

/** What spreadsheets take for the start of a formula, full width signs included. */
const FORMULA = /^\s*[=+\-@\uff1d\uff0b\uff0d\uff20]/;
/** `-12.50`, `+33 6 12`, `- 1 234,50 €`, `-`: signs that start no formula. */
const NUMBER = /^\s*[+-]\s*\p{Sc}?[\d\s.,'\u2019]*[%\u2030\p{Sc}]?\s*$/u;

/**
 * One table of `toTables()` as CSV (RFC 4180), its lines ending with `\r\n`. Cells that hold a
 * formula are neutralized: a PDF may come from anyone, and a spreadsheet would run them.
 *
 * @public
 */
export function tableToCSV(table: Pick<Table, 'rows'>, options: TableToCSVOptions = {}): string {
  const { separator = ',', keepFormulas = false } = options;
  if (!SEPARATORS.includes(separator)) {
    throw new PdfBastionError(
      'INVALID_ARGUMENT',
      "tableToCSV(): separator must be ',', ';', '\\t' or '|'.",
    );
  }
  const write = (cell: string): string => {
    const text = !keepFormulas && FORMULA.test(cell) && !NUMBER.test(cell) ? `'${cell}` : cell;
    const quoted = text.includes(separator) || /["\r\n]|^\s|\s$/.test(text);
    return quoted ? `"${text.replaceAll('"', '""')}"` : text;
  };
  return table.rows.map((row) => `${row.map(write).join(separator)}\r\n`).join('');
}
