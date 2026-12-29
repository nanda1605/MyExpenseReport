import { tx } from '../../test/data';
import type { Category } from '../../domain/types';
import { detectMapping, parseCsv, toRawRows, type ColumnMapping } from '../import/csv';
import { reportToCsv, toCsv } from './exportCsv';

const category = (id: string, name: string): Category => ({ id, name, type: 'expense', icon: '', color: '#000', order: 0, archived: false });
const CATEGORIES = [category('food', 'Food'), category('pay', 'Salary')];
const rows = [
  tx({ id: 'b', date: '2026-03-06', type: 'income', category: 'pay', amountCents: 200000, note: 'March; "bonus"\nincluded' }),
  tx({ id: 'a', date: '2026-03-05', category: 'food', amountCents: 1250, note: 'Lidl' }),
  tx({ id: 'c', date: '2026-03-07', category: 'gone', amountCents: 5, note: '' }),
  tx({ id: 'd', date: '2026-03-07', deleted: true }),
];

it('writes all entries for a German spreadsheet, oldest first, with names', () => {
  const csv = toCsv(rows, CATEGORIES);
  expect(csv.startsWith('\uFEFFDate;Type;Amount;Category;categoryId;Note;Entered by\r\n')).toBe(true);
  expect(csv).toContain('2026-03-05;expense;-12,50;Food;food;Lidl;Partner 1\r\n');
  expect(csv).toContain('2026-03-06;income;2000,00;Salary;pay;');
  expect(csv).toContain('2026-03-07;expense;-0,05;Unknown category;gone;;Partner 1');
  expect(csv.indexOf('2026-03-05')).toBeLessThan(csv.indexOf('2026-03-06'));
  expect(csv.match(/\r\n/g)).toHaveLength(4);
});

it('can be read back by the import', () => {
  const parsed = parseCsv(toCsv(rows, CATEGORIES));
  const mapping = detectMapping(parsed.headers, parsed.rows) as ColumnMapping;
  expect(toRawRows(parsed.rows, mapping, parsed.headers)).toEqual({
    errors: [],
    rows: [
      { date: '2026-03-05', note: 'Lidl', signedCents: -1250 },
      { date: '2026-03-06', note: 'March; "bonus"\nincluded', signedCents: 200000 },
      { date: '2026-03-07', note: '', signedCents: -5 },
    ],
  });
});

it('keeps a spreadsheet from running a note as a formula', () => {
  for (const note of ['=1+1', '+49 170', '-x', '@SUM(A1)']) {
    expect(parseCsv(toCsv([tx({ note })], CATEGORIES)).rows[0][5]).toBe(`'${note}`);
  }
});

it('writes a report with category names', () => {
  const csv = reportToCsv(
    [
      { category: 'food', totalCents: 30000, percent: 75 },
      { category: 'gone', totalCents: 10000, percent: 25 },
    ],
    CATEGORIES,
  );
  expect(csv).toBe('\uFEFFCategory;Amount;Percent\r\nFood;300,00;75\r\nUnknown category;100,00;25\r\n');
});
