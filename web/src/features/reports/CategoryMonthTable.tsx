import { categoryByMonth, monthlySeries } from '../../domain/reports';
import type { Transaction } from '../../domain/transaction';
import type { Category } from '../../domain/types';
import { formatAmount } from '../../lib/money';
import { MONTHS } from './months';
import { describeCategory } from './shares';

const cell = 'px-2 py-1 text-right tabular-nums';
const head = 'sticky left-0 bg-surface px-2 py-1 text-left font-medium';

const amount = (cents: number) => (cents === 0 ? '' : formatAmount(cents));

interface Props {
  year: number;
  type: Transaction['type'];
  label: string; // "Expense"
  transactions: Transaction[];
  categories: Category[] | undefined;
}

// Amounts in euros. Scrolls sideways on a phone, with the names staying put.
export function CategoryMonthTable({ year, type, label, transactions, categories }: Props) {
  const ofYear = transactions.filter((t) => t.date.startsWith(`${year}-`));
  // Rows come from the months, not the year's totals: entries that cancel out still happened.
  const rows = [...categoryByMonth(ofYear, year, type)]
    .map(([category, months]) => ({ category, months, totalCents: months.reduce((sum, cents) => sum + cents, 0) }))
    .sort((a, b) => b.totalCents - a.totalCents || a.category.localeCompare(b.category));
  const columns = monthlySeries(ofYear, year).map((month) => month[type]);
  const total = rows.reduce((sum, row) => sum + row.totalCents, 0);

  return (
    <div className="overflow-x-auto rounded-lg bg-surface" tabIndex={0} role="region" aria-label={`${label} table ${year}`}>
      <table className="w-full whitespace-nowrap text-sm">
        <caption className="px-2 py-1 text-left font-semibold">
          {label} by month {year}
        </caption>
        <thead>
          <tr className="text-muted">
            <th scope="col" className={head}>
              Category
            </th>
            {MONTHS.map((month) => (
              <th key={month} scope="col" className={cell}>
                {month}
              </th>
            ))}
            <th scope="col" className={cell}>
              Total
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.category} className="border-t border-bg">
              <th scope="row" className={head}>
                {describeCategory(categories, row.category).name}
              </th>
              {row.months.map((cents, i) => (
                <td key={MONTHS[i]} className={cell}>
                  {amount(cents)}
                </td>
              ))}
              <td className={`${cell} font-semibold`}>{formatAmount(row.totalCents)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="border-t border-muted font-semibold">
            <th scope="row" className={head}>
              Total
            </th>
            {columns.map((cents, i) => (
              <td key={MONTHS[i]} className={cell}>
                {amount(cents)}
              </td>
            ))}
            <td className={cell}>{formatAmount(total)}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}
