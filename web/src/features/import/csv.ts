// CSV bank statements (task 4.1). Pure: the caller reads and decodes the file.
import Papa from 'papaparse';
import { parseAmount } from '../../lib/money';
import type { RawRow } from './types';

export interface ColumnMapping {
  date: number;
  note: number;
  amount?: number;
  debit?: number;
  credit?: number;
  sign?: number; // a column marking each amount as money out (S, Soll) or in (H, Haben)
  dateFormat: string;
  decimal: ',' | '.';
}

// Whether every column that toRawRows needs has been chosen.
export const isComplete = (m: Partial<ColumnMapping>): m is ColumnMapping =>
  m.date !== undefined &&
  m.note !== undefined &&
  m.dateFormat !== undefined &&
  m.decimal !== undefined &&
  (m.amount !== undefined || (m.debit !== undefined && m.credit !== undefined));

// True if the file says which way the money went by other means than the sign of the amount.
export const hasExplicitDirection = (m: Partial<ColumnMapping>) =>
  m.debit !== undefined || m.credit !== undefined || m.sign !== undefined;

// Counted on the header line, outside quotes: values may hold decimal commas.
function detectDelimiter(text: string): ';' | ',' {
  const header = (text.split(/\r?\n/).find((line) => line.trim() !== '') ?? '').replace(/"[^"]*"/g, '');
  return header.split(',').length > header.split(';').length ? ',' : ';';
}

export function parseCsv(text: string): { headers: string[]; rows: string[][]; delimiter: string } {
  const clean = text.replace(/^\uFEFF/, '');
  const delimiter = detectDelimiter(clean);
  const { data, errors } = Papa.parse<string[]>(clean, { delimiter, skipEmptyLines: 'greedy' });
  // A broken quote swallows what follows into one cell, merging or losing rows.
  if (errors.some((e) => e.type === 'Quotes')) {
    throw new Error('The file has a quote that is never closed or has text after it');
  }
  const [headers = [], ...rows] = data;
  return { headers: headers.map((h) => h.trim()), rows, delimiter };
}

// ---- Values ---------------------------------------------------------------------------------

const DATE_FORMATS: Record<string, { pattern: RegExp; parts: (m: string[]) => string[] }> = {
  'dd.MM.yyyy': { pattern: /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/, parts: ([d, m, y]) => [y, m, d] },
  'dd.MM.yy': { pattern: /^(\d{1,2})\.(\d{1,2})\.(\d{2})$/, parts: ([d, m, y]) => [`20${y}`, m, d] },
  'yyyy-MM-dd': { pattern: /^(\d{4})-(\d{2})-(\d{2})$/, parts: ([y, m, d]) => [y, m, d] },
  'dd/MM/yyyy': { pattern: /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/, parts: ([d, m, y]) => [y, m, d] },
};

export const DATE_FORMAT_NAMES = Object.keys(DATE_FORMATS);

// YYYY-MM-DD, or null if the text is not a real date in that format.
function parseDate(text: string, format: string): string | null {
  const spec = DATE_FORMATS[format];
  const match = spec?.pattern.exec(text.trim());
  if (!match) return null;
  const [year, month, day] = spec.parts(match.slice(1));
  const iso = `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
  const parsed = new Date(`${iso}T00:00:00Z`);
  // Rejects 31.02., which Date would roll over into March.
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(iso) ? iso : null;
}

// What a Soll/Haben or debit/credit marker does to the amount.
// A Map, so that a cell reading "constructor" finds nothing.
const MARKERS = new Map<string, 1 | -1>([
  ['s', -1], ['soll', -1], ['d', -1], ['dr', -1], ['debit', -1],
  ['h', 1], ['haben', 1], ['c', 1], ['cr', 1], ['credit', 1],
]);

// Banks often write the currency into the amount cell.
const withoutCurrency = (text: string) => text.replace(/€|EUR/g, '').trim();

// ---- Rows -----------------------------------------------------------------------------------

export function toRawRows(
  rows: string[][],
  m: ColumnMapping,
  headers: string[],
): { rows: RawRow[]; errors: { rowIndex: number; reason: string }[] } {
  const out: RawRow[] = [];
  const errors: { rowIndex: number; reason: string }[] = [];
  // Up to the last named column: a trailing delimiter in the heading line adds an unnamed one.
  const width = headers.reduce((last, name, i) => (name.trim() === '' ? last : i + 1), 0);

  // Past that, only a mapped column the heading line does have may hold a value.
  const mapped = [m.date, m.note, m.amount, m.debit, m.credit, m.sign];
  const expected = (i: number) => i < width || (i < headers.length && mapped.includes(i));

  rows.forEach((row, rowIndex) => {
    const cell = (column: number | undefined) => (column === undefined ? '' : (row[column] ?? '').trim());
    const fail = (reason: string) => errors.push({ rowIndex, reason });

    // A field too many or too few shifts the values, so part of an amount could be read as all of it.
    if (row.length < width || row.some((value, i) => !expected(i) && value.trim() !== '')) {
      return fail(`the row has ${row.length} fields where the headings have ${width}`);
    }

    const date = parseDate(cell(m.date), m.dateFormat);
    if (date === null) return fail(`"${cell(m.date)}" is not a ${m.dateFormat} date`);

    // null: an empty cell. undefined: not an amount.
    const amountIn = (column: number | undefined) => {
      const text = withoutCurrency(cell(column));
      return text === '' ? null : (parseAmount(text, m.decimal) ?? undefined);
    };

    let signedCents: number;
    if (m.amount !== undefined) {
      const amount = amountIn(m.amount);
      if (amount === null || amount === undefined) return fail(`"${cell(m.amount)}" is not an amount`);
      signedCents = amount;
      if (m.sign !== undefined) {
        const direction = MARKERS.get(cell(m.sign).toLowerCase());
        if (direction === undefined) return fail(`"${cell(m.sign)}" does not say whether this is money in or out`);
        if (direction === 1 && amount < 0) return fail('a negative amount is marked as money in');
        signedCents = direction * Math.abs(amount);
      }
    } else {
      const debit = amountIn(m.debit);
      const credit = amountIn(m.credit);
      if (debit === undefined || credit === undefined) return fail('the debit or credit cell is not an amount');
      if (debit && credit) return fail('the row has both a debit and a credit');
      if (credit && credit < 0) return fail('the credit amount is negative');
      signedCents = debit ? -Math.abs(debit) : (credit ?? 0);
    }
    if (signedCents === 0) return fail('the amount is zero or missing');

    out.push({ date, note: cell(m.note), signedCents });
  });

  return { rows: out, errors };
}

// ---- Detection ------------------------------------------------------------------------------

// Header names, the preferred first. German banks, then English.
const DATE_NAMES = [/^buchungs(tag|datum)/, /^(datum|date|booking date|transaction date)/, /^(valuta|wertstellung|value date)/];
const NOTE_NAMES = [
  /verwendungszweck/,
  /^(beschreibung|description|purpose|details)/,
  /^(memo|note|notiz)/,
  /(empfänger|auftraggeber|zahlungsbeteiligt|payee|^name$)/,
  /^buchungstext/,
];
const AMOUNT_NAMES = [/^(betrag|amount|umsatz)\b/, /betrag$/];
// Whole names only: a "Soll/Haben" column marks the sign and holds no amount.
const column = (words: string) => [new RegExp(`^(${words})( *\\(?(eur|€)\\)?| in eur)?$`)];
const DEBIT_NAMES = column('soll|debit|belastung|ausgabe|withdrawal');
const CREDIT_NAMES = column('haben|credit|gutschrift|einnahme|deposit');
const SIGN_NAMES = [/^(soll ?[/-] ?haben|s ?\/ ?h|(debit|credit) ?[/-] ?(debit|credit)|(cr|dr) ?\/ ?(cr|dr))([ -]?kennzeichen)?$/];

const SAMPLE = 200;

export function detectMapping(headers: string[], rows: string[][]): Partial<ColumnMapping> {
  const names = headers.map((h) => h.trim().toLowerCase());
  const find = (patterns: RegExp[]) => {
    for (const pattern of patterns) {
      const i = names.findIndex((name) => pattern.test(name));
      if (i >= 0) return i;
    }
    return undefined;
  };
  const values = (i: number) => rows.slice(0, SAMPLE).map((r) => (r[i] ?? '').trim()).filter((v) => v !== '');
  // The one format every value of the column fits.
  const formatOf = (i: number) => {
    const sample = values(i);
    return sample.length === 0
      ? undefined
      : Object.keys(DATE_FORMATS).find((format) => sample.every((v) => parseDate(v, format) !== null));
  };

  const mapping: Partial<ColumnMapping> = {};
  const date = find(DATE_NAMES) ?? names.map((_, i) => i).find((i) => formatOf(i) !== undefined);
  if (date !== undefined) {
    mapping.date = date;
    const format = formatOf(date);
    if (format) mapping.dateFormat = format;
  }

  const note = find(NOTE_NAMES);
  if (note !== undefined) mapping.note = note;

  const amount = find(AMOUNT_NAMES);
  const debit = find(DEBIT_NAMES);
  const credit = find(CREDIT_NAMES);
  if (amount !== undefined) {
    mapping.amount = amount;
    // By its heading, or else the one unnamed column that holds nothing but S and H.
    const unnamed = names
      .map((_, i) => i)
      .filter((i) => names[i] === '' && values(i).length > 0 && values(i).every((v) => /^(s|h|soll|haben)$/i.test(v)));
    const sign = find(SIGN_NAMES) ?? (unnamed.length === 1 ? unnamed[0] : undefined);
    if (sign !== undefined) mapping.sign = sign;
  } else if (debit !== undefined && credit !== undefined) Object.assign(mapping, { debit, credit });

  const amounts = [mapping.amount, mapping.debit, mapping.credit]
    .flatMap((i) => (i === undefined ? [] : values(i)))
    .map(withoutCurrency);
  const comma = amounts.some((v) => /,\d{1,2}$/.test(v));
  const point = amounts.some((v) => /\.\d{1,2}$/.test(v));
  if (comma !== point) mapping.decimal = comma ? ',' : '.';

  return mapping;
}
