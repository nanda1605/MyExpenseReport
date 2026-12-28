import { type ColumnMapping, detectMapping, parseCsv, toRawRows } from './csv';

const GERMAN = [
  '"Buchungstag";"Verwendungszweck";"Betrag (EUR)"',
  '"01.03.2026";"LIDL; Filiale Berlin";"-12,34"',
  '"02.03.2026";"Gehalt März";"1.234,56"',
].join('\r\n');

const mapping: ColumnMapping = { date: 0, note: 1, amount: 2, dateFormat: 'dd.MM.yyyy', decimal: ',' };
const HEADERS = ['Datum', 'Text', 'Betrag'];
const SPLIT = ['Datum', 'Text', 'Soll', 'Haben'];

describe('parseCsv', () => {
  it('reads a semicolon file with quoted notes that contain the delimiter', () => {
    expect(parseCsv(GERMAN)).toEqual({
      delimiter: ';',
      headers: ['Buchungstag', 'Verwendungszweck', 'Betrag (EUR)'],
      rows: [
        ['01.03.2026', 'LIDL; Filiale Berlin', '-12,34'],
        ['02.03.2026', 'Gehalt März', '1.234,56'],
      ],
    });
  });

  it('reads a comma file, also when the header is quoted and contains a semicolon', () => {
    const parsed = parseCsv('Date,"Note; details",Amount\n2026-03-01,"Coffee, large",-3.50\n');
    expect(parsed.delimiter).toBe(',');
    expect(parsed.rows).toEqual([['2026-03-01', 'Coffee, large', '-3.50']]);
  });

  it('drops a byte order mark and empty lines', () => {
    const parsed = parseCsv('\uFEFFDatum;Betrag\n\n01.03.2026;1,00\n;\n\n');
    expect(parsed.headers).toEqual(['Datum', 'Betrag']);
    expect(parsed.rows).toEqual([['01.03.2026', '1,00']]);
  });

  // The rows after the quote would otherwise end up inside one cell and vanish.
  it('refuses a file with a quote that is never closed', () => {
    expect(() => parseCsv('Datum;Text\n01.03.2026;"open\n02.03.2026;next\n')).toThrow(/quote/i);
  });

  // The first row's date and the second row's amount would come out as one transaction.
  it('refuses a file with text after a closing quote', () => {
    expect(() => parseCsv('Datum;Text;Betrag\n01.03.2026;"broken"x;1,00\n02.03.2026;"fine";2,00')).toThrow(/quote/i);
  });

  it('keeps quotes that are doubled or inside an unquoted value', () => {
    const parsed = parseCsv('Datum;Text\n01.03.2026;"say ""hi"""\n02.03.2026;12" pizza');
    expect(parsed.rows).toEqual([['01.03.2026', 'say "hi"'], ['02.03.2026', '12" pizza']]);
  });

  it('returns nothing for an empty file', () => {
    expect(parseCsv('')).toEqual({ headers: [], rows: [], delimiter: ';' });
  });
});

describe('toRawRows', () => {
  it('converts dd.MM.yyyy and 1.234,56 to a date and signed cents', () => {
    expect(toRawRows(parseCsv(GERMAN).rows, mapping, HEADERS)).toEqual({
      rows: [
        { date: '2026-03-01', note: 'LIDL; Filiale Berlin', signedCents: -1234 },
        { date: '2026-03-02', note: 'Gehalt März', signedCents: 123456 },
      ],
      errors: [],
    });
  });

  it.each([
    ['dd.MM.yy', '1.3.26'],
    ['yyyy-MM-dd', '2026-03-01'],
    ['dd/MM/yyyy', '01/03/2026'],
  ])('reads a date written as %s', (dateFormat, date) => {
    expect(toRawRows([[date, 'x', '1,00']], { ...mapping, dateFormat }, HEADERS).rows[0].date).toBe('2026-03-01');
  });

  it('reads an amount with a currency and a decimal point', () => {
    const rows = [['01.03.2026', 'x', '-1,234.50 €'], ['01.03.2026', 'y', 'EUR 7']];
    expect(toRawRows(rows, { ...mapping, decimal: '.' }, HEADERS).rows.map((r) => r.signedCents)).toEqual([-123450, 700]);
  });

  it('takes the sign from separate debit and credit columns', () => {
    const rows = [
      ['01.03.2026', 'a', '12,00', ''],
      ['01.03.2026', 'b', '-12,00', ''], // some banks sign the debit column too
      ['01.03.2026', 'c', '', '5,00'],
      ['01.03.2026', 'd', '0,00', '5,00'],
    ];
    const m = { date: 0, note: 1, debit: 2, credit: 3, dateFormat: 'dd.MM.yyyy', decimal: ',' } as const;
    expect(toRawRows(rows, m, SPLIT).rows.map((r) => r.signedCents)).toEqual([-1200, -1200, 500, 500]);
  });

  it('reports every row it cannot read, with its index, and drops none silently', () => {
    const rows = [
      ['01.03.2026', 'good', '1,00'],
      ['31.02.2026', 'no such day', '1,00'],
      ['2026-03-01', 'other format', '1,00'],
      ['01.03.2026', 'no amount', ''],
      ['01.03.2026', 'not an amount', '12.34'],
      ['01.03.2026', 'zero', '0,00'],
      ['Endsaldo'],
    ];
    const { rows: good, errors } = toRawRows(rows, mapping, HEADERS);
    expect(good).toHaveLength(1);
    expect(errors.map((e) => e.rowIndex)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(errors.every((e) => e.reason.length > 0)).toBe(true);
    expect(good.length + errors.length).toBe(rows.length);
  });

  it.each([
    ['both debit and credit', ['01.03.2026', 'x', '1,00', '2,00']],
    ['neither', ['01.03.2026', 'x', '', '']],
    ['a negative credit, whose sign would be a guess', ['01.03.2026', 'x', '', '-2,00']],
  ])('reports a row with %s', (_, row) => {
    const m = { date: 0, note: 1, debit: 2, credit: 3, dateFormat: 'dd.MM.yyyy', decimal: ',' } as const;
    expect(toRawRows([row], m, SPLIT)).toMatchObject({ rows: [], errors: [{ rowIndex: 0 }] });
  });
});

describe('a row that does not match the headings', () => {
  // Without quotes, the thousands comma of 1,234.50 splits the amount into "1" and "234.50".
  it('is reported when it has an extra field, not imported with part of its amount', () => {
    const { headers, rows } = parseCsv('Date,Description,Amount\n2026-03-01,Store,1,234.50\n2026-03-02,Cafe,3.50');
    const m = { date: 0, note: 1, amount: 2, dateFormat: 'yyyy-MM-dd', decimal: '.' } as const;
    const result = toRawRows(rows, m, headers);
    expect(result.rows).toEqual([{ date: '2026-03-02', note: 'Cafe', signedCents: 350 }]);
    expect(result.errors).toEqual([{ rowIndex: 0, reason: expect.stringMatching(/field/) }]);
  });

  it('is reported when the extra field lands under an unnamed last column', () => {
    const rows = [['01.03.2026', 'x', '1', '234,50']];
    expect(toRawRows(rows, mapping, [...HEADERS, '']).errors).toHaveLength(1);
  });

  // The user may map a column that has no heading, such as one behind a trailing delimiter.
  it('is accepted when the field under an unnamed heading is mapped', () => {
    const { headers, rows } = parseCsv('Datum;Betrag;\n01.03.2026;7,00;Miete');
    const result = toRawRows(rows, { ...mapping, amount: 1, note: 2 }, headers);
    expect(result).toEqual({ rows: [{ date: '2026-03-01', note: 'Miete', signedCents: 700 }], errors: [] });
  });

  it('is reported when a mapped column lies beyond the heading line', () => {
    const rows = [['01.03.2026', 'x', '1,00', 'S']];
    expect(toRawRows(rows, { ...mapping, sign: 3 }, HEADERS).errors).toHaveLength(1);
  });

  it('is reported when a field is missing', () => {
    expect(toRawRows([['01.03.2026', '1,00']], mapping, HEADERS).errors).toHaveLength(1);
  });

  it('is accepted when the extra fields are empty, as after a trailing delimiter', () => {
    expect(toRawRows([['01.03.2026', 'x', '1,00', '']], mapping, HEADERS).rows).toHaveLength(1);
    expect(toRawRows([['01.03.2026', 'x', '1,00']], mapping, [...HEADERS, '']).rows).toHaveLength(1);
  });
});

describe('an amount with a separate Soll/Haben marker', () => {
  const text = 'Datum;Verwendungszweck;Betrag;Soll/Haben\n01.03.2026;Miete;700,00;S\n02.03.2026;Gehalt;2.000,00;H';

  it('is found and takes its sign from the marker', () => {
    const { headers, rows } = parseCsv(text);
    const found = detectMapping(headers, rows);
    expect(found).toEqual({ ...mapping, sign: 3 });
    expect(toRawRows(rows, found as ColumnMapping, headers).rows.map((r) => r.signedCents)).toEqual([-70000, 200000]);
  });

  it('is found by its values under an unnamed column', () => {
    const rows = [['01.03.2026', 'x', '1,00', 'S'], ['01.03.2026', 'y', '1,00', 'H']];
    expect(detectMapping(['Datum', 'Text', 'Betrag', ''], rows)).toMatchObject({ amount: 2, sign: 3 });
  });

  // A one-letter note is not a marker: it would turn income into spending.
  it('is not looked for in the note column', () => {
    const found = detectMapping(['Datum', 'Verwendungszweck', 'Betrag'], [['01.03.2026', 'S', '7,00']]);
    expect(found).toMatchObject({ note: 1, amount: 2 });
    expect(found).not.toHaveProperty('sign');
  });

  // Under a heading of its own, an S may be a category or a code. The user can still map it.
  it('is not guessed from a column with an unrelated heading', () => {
    const rows = [['01.03.2026', 'Gutschrift', '7,00', 'S']];
    expect(detectMapping(['Datum', 'Verwendungszweck', 'Betrag', 'Kategorie'], rows)).not.toHaveProperty('sign');
  });

  it('is not guessed when two unnamed columns could be the marker', () => {
    const rows = [['01.03.2026', 'x', '1,00', 'S', 'H']];
    expect(detectMapping(['Datum', 'Text', 'Betrag', '', ''], rows)).not.toHaveProperty('sign');
  });

  it.each([
    ['S', -100],
    ['soll', -100],
    ['DR', -100],
    ['h', 100],
    ['Haben', 100],
    ['CR', 100],
  ])('reads the marker %s', (marker, cents) => {
    const rows = [['01.03.2026', 'x', '1,00', marker]];
    expect(toRawRows(rows, { ...mapping, sign: 3 }, [...HEADERS, 'S/H']).rows[0].signedCents).toBe(cents);
  });

  it.each([
    ['no marker', ['01.03.2026', 'x', '1,00', '']],
    ['an unknown marker', ['01.03.2026', 'x', '1,00', 'X']],
    ['a negative amount marked as income', ['01.03.2026', 'x', '-1,00', 'H']],
    // Names every plain object answers to.
    ['the marker constructor', ['01.03.2026', 'x', '1,00', 'constructor']],
    ['the marker __proto__', ['01.03.2026', 'x', '1,00', '__proto__']],
  ])('reports a row with %s', (_, row) => {
    expect(toRawRows([row], { ...mapping, sign: 3 }, [...HEADERS, 'S/H'])).toMatchObject({ rows: [], errors: [{ rowIndex: 0 }] });
  });
});

describe('detectMapping', () => {
  it('finds the columns, date format and decimal of a German statement', () => {
    const { headers, rows } = parseCsv(GERMAN);
    expect(detectMapping(headers, rows)).toEqual(mapping);
  });

  it('prefers the booking date and the purpose, and ignores the balance', () => {
    const headers = ['Wertstellung', 'Buchungstag', 'Buchungstext', 'Verwendungszweck', 'Saldo', 'Umsatz in EUR'];
    const rows = [['02.03.2026', '01.03.2026', 'Lastschrift', 'Miete', '900,00', '-700,00']];
    expect(detectMapping(headers, rows)).toMatchObject({ date: 1, note: 3, amount: 5 });
  });

  it('finds debit and credit columns in an English statement', () => {
    const headers = ['Date', 'Description', 'Debit', 'Credit'];
    const rows = [['2026-03-01', 'Rent', '700.00', ''], ['2026-03-02', 'Pay', '', '2,000.00']];
    expect(detectMapping(headers, rows)).toEqual({ date: 0, note: 1, debit: 2, credit: 3, dateFormat: 'yyyy-MM-dd', decimal: '.' });
  });

  it('does not take a Soll/Haben marker for a debit column', () => {
    const found = detectMapping(['Datum', 'Betrag', 'Soll/Haben'], [['01.03.2026', '1,00', 'S']]);
    expect(found).not.toHaveProperty('debit');
    expect(found.sign).toBe(2);
  });

  it('finds the date column by its values when the header says nothing', () => {
    expect(detectMapping(['A', 'B'], [['x', '01.03.2026']])).toMatchObject({ date: 1, dateFormat: 'dd.MM.yyyy' });
  });

  // Better asked than guessed: month and day would be swapped.
  it('leaves the date format open when the values do not all fit one', () => {
    const rows = [['03/04/2026'], ['03/25/2026']];
    expect(detectMapping(['Date'], rows)).toEqual({ date: 0 });
  });

  it('leaves the decimal open when the amounts point both ways or neither', () => {
    expect(detectMapping(['Betrag'], [['1,50'], ['1.50']])).toEqual({ amount: 0 });
    expect(detectMapping(['Betrag'], [['100'], ['1.000']])).toEqual({ amount: 0 });
  });
});
