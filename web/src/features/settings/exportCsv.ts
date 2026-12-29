// CSV files (task 5.4), as a German spreadsheet reads them: ";" between fields, decimal commas, and a
// byte order mark so that umlauts arrive. Pure.
import type { CategoryShare } from '../../domain/reports';
import type { Transaction } from '../../domain/transaction';
import type { Category } from '../../domain/types';

// A cell that starts like a formula would be run by a spreadsheet, and notes come from bank
// statements. The apostrophe keeps it text.
const text = (value: string) => (/^[=+\-@\t\r]/.test(value) ? `'${value}` : value);

const field = (value: string) => (/[;"\r\n]|^ | $/.test(value) ? `"${value.replace(/"/g, '""')}"` : value);

const file = (rows: string[][]) => '\uFEFF' + rows.map((row) => `${row.map(field).join(';')}\r\n`).join('');

// No thousands separators, so every program reads it as a number.
const amount = (cents: number) => (cents / 100).toFixed(2).replace('.', ',');

const nameIn = (categories: Category[]) => {
  const names = new Map(categories.map((c) => [c.id, c.name]));
  return (id: string) => text(names.get(id) ?? 'Unknown category');
};

// Oldest first, without deleted entries. Money out is negative, so the file can be imported again.
export function toCsv(txs: Transaction[], categories: Category[]): string {
  const name = nameIn(categories);
  const rows = txs
    .filter((t) => !t.deleted)
    .sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt))
    .map((t) => [
      t.date,
      t.type,
      amount(t.type === 'expense' ? -t.amountCents : t.amountCents),
      name(t.category),
      text(t.category),
      text(t.note),
      text(t.createdByName),
    ]);
  return file([['Date', 'Type', 'Amount', 'Category', 'categoryId', 'Note', 'Entered by'], ...rows]);
}

export function reportToCsv(rows: CategoryShare[], categories: Category[]): string {
  const name = nameIn(categories);
  return file([['Category', 'Amount', 'Percent'], ...rows.map((r) => [name(r.category), amount(r.totalCents), String(r.percent)])]);
}
